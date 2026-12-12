import { create } from 'zustand';
import {
  buildLinkIndex,
  extractLinks,
  resolveLinks,
  type LinkDoc,
  type ResolvedLinks,
} from '@/lib/link-graph';
import { isTauri, type StudyFile } from '@/lib/tauri-commands';
import { isExternalPath } from '@/lib/utils';
import { fileKey } from '@/store/annotations';
import { useCanvas, type Resource } from '@/store/canvas';
import { resolveWikiLink, useLibrary } from '@/store/library';
import { useNotes } from '@/store/notes';
import { openFileOnCanvas, readDocumentText } from '@/lib/workspace-actions';
import { collectConcepts, findMentions, type ConceptMention } from '@/lib/auto-links';
import { useApp } from '@/store/app';
import { deleteTextEntry, getTextEntry, setTextEntry, sharedTextEntries } from '@/lib/text-cache';

/* ---------- Node identity ---------- */

/** The stable node id for a canvas resource: its file when it has one, else a
 * workspace-scoped resource id (resource ids are workspace-local). */
export function resourceNodeId(workspaceId: string, resource: Resource): string {
  return resource.filePath ?? `res:${workspaceId}/${resource.id}`;
}

export type GraphKind = 'note' | 'pdf' | 'book' | 'card' | 'article' | 'other';

export interface GraphNode {
  id: string;
  title: string;
  kind: GraphKind;
  /** Wiki-link mentions (resolved endpoints) + connector endpoints. */
  degree: number;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: 'link' | 'connector' | 'auto';
  label?: string;
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Phantom targets: link text that resolves to no file (dashed nodes). */
  unresolved: string[];
  backlinks: ResolvedLinks['backlinks'];
  outgoing: ResolvedLinks['outgoing'];
  /** The indexed documents (live note buffers included), by node id. */
  docs: Map<string, LinkDoc>;
}

interface GraphState {
  open: boolean;
  /** Bumped whenever the index changes so the view recomputes. */
  revision: number;
  indexing: { done: number; total: number };
  /** A path to spotlight in the graph (e.g. the note the panel opened from). */
  focus: string | null;
  show: (focus?: string | null) => void;
  hide: () => void;
  setFocus: (focus: string | null) => void;
}

/* ---------- Index machinery (same pattern as the search store) ---------- */

/* File text itself lives in the shared cache (src/lib/text-cache.ts), shared
 * with the search store. This store keeps only the parsed wiki-link targets
 * per path — small arrays beside the one copy of the text. */
const linksCache = new Map<string, { text: string; links: string[] }>();
const MAX_CACHED = 500;
let chain: Promise<void> = Promise.resolve();
let indexed = false;

function linksFor(path: string, text: string): string[] {
  const cached = linksCache.get(path);
  if (cached && cached.text === text) return cached.links;
  const links = extractLinks(text);
  linksCache.delete(path);
  linksCache.set(path, { text, links });
  while (linksCache.size > MAX_CACHED) {
    const oldest = linksCache.keys().next().value;
    if (oldest === undefined) break;
    linksCache.delete(oldest);
  }
  return links;
}

function setCache(path: string, key: string, doc: LinkDoc) {
  setTextEntry(path, key, doc.markdown, { kind: 'note', title: doc.title });
  linksFor(path, doc.markdown);
}

function linkable(file: StudyFile): boolean {
  return file.file_type === 'Markdown' || file.file_type === 'Text';
}

function docTitle(file: StudyFile): string {
  return file.name.replace(/\.(md|markdown|txt)$/i, '');
}

/** Read one note's text and cache its links. Skips files already current. */
async function indexFile(file: StudyFile, done: number, total: number): Promise<boolean> {
  if (!linkable(file)) return false;
  const key = fileKey({ ...file, isExternal: isExternalPath(file.path) });
  const existing = getTextEntry(file.path);
  if (existing && existing.key === key) {
    // Text already extracted (e.g. by the search index) — just ensure links.
    linksFor(file.path, existing.text);
    return false;
  }
  try {
    const buffer = useNotes.getState().buffers[file.path];
    const markdown = buffer && buffer.status === 'ready' ? buffer.content : (await readDocumentText(file.path, 120_000)).text;
    setCache(file.path, key, { path: file.path, title: docTitle(file), markdown });
  } catch {
    // Unreadable files are simply left out of the index.
  }
  useGraph.setState({ indexing: { done: done + 1, total } });
  return true;
}

async function runIndex() {
  if (!isTauri()) {
    indexed = true;
    return;
  }
  const library = useLibrary.getState();
  const files = library.loaded ? library.files : await library.refresh();
  const notes = files.filter(linkable);
  const pending = notes.filter((file) => {
    const existing = getTextEntry(file.path);
    return !existing || existing.key !== fileKey({ ...file, isExternal: isExternalPath(file.path) });
  }).length;
  useGraph.setState({ indexing: { done: 0, total: pending } });
  let done = 0;
  for (const file of notes) {
    const added = await indexFile(file, done, pending);
    if (added) done += 1;
  }
  indexed = true;
  useGraph.setState({ indexing: { done: pending, total: pending } });
  useGraph.setState((state) => ({ revision: state.revision + 1 }));
}

function ensureIndex() {
  if (indexed) return;
  chain = chain.then(runIndex).catch(() => undefined);
}

/** Current doc text for a cached path, with the live note buffer on top. */
function docFor(path: string, markdown: string): LinkDoc {
  const buffer = useNotes.getState().buffers[path];
  const text = buffer && buffer.status === 'ready' ? buffer.content : markdown;
  const entry = getTextEntry(path);
  const cached = linksCache.get(path);
  const links = cached && cached.text === text ? cached.links : undefined;
  return { path, title: entry?.title ?? path, markdown: text, links };
}

/** Cards and articles across all workspaces, keyed as resource nodes. */
function resourceDocs(): Array<LinkDoc & { kind: GraphKind }> {
  const { workspaces } = useCanvas.getState();
  return workspaces.flatMap((workspace) =>
    workspace.resources.flatMap((resource): Array<LinkDoc & { kind: GraphKind }> => {
      if (resource.type === 'board') {
        const list = useCanvas.getState().boards[resource.boardWorkspaceId ?? workspace.id] ?? [];
        const target = list.find((board) => board.id === resource.boardId);
        return [{
          path: resourceNodeId(workspace.id, resource),
          title: resource.title,
          markdown: [resource.title, target?.name ?? '', ...(target?.resources.map((item) => item.title) ?? [])].join('\n'),
          kind: 'other' as GraphKind,
        }];
      }
      if (resource.content) {
        const kind: GraphKind = resource.type === 'card' ? 'card' : resource.type === 'article' ? 'article' : 'other';
        return [{ path: resourceNodeId(workspace.id, resource), title: resource.title, markdown: resource.content, kind }];
      }
      return [];
    }),
  );
}

/** Connector edges from every workspace, mapped onto node ids. */
function connectorEdges(): GraphEdge[] {
  const { workspaces } = useCanvas.getState();
  return workspaces.flatMap((workspace) =>
    workspace.connectors.flatMap((connector): GraphEdge[] => {
      const from = workspace.resources.find((resource) => resource.id === connector.from);
      const to = workspace.resources.find((resource) => resource.id === connector.to);
      if (!from || !to) return [];
      return [{ from: resourceNodeId(workspace.id, from), to: resourceNodeId(workspace.id, to), kind: 'connector', label: connector.label }];
    }),
  );
}

function kindForFile(file: StudyFile): GraphKind {
  switch (file.file_type) {
    case 'Markdown':
    case 'Text':
      return 'note';
    case 'Pdf':
      return 'pdf';
    case 'Book':
      return 'book';
    default:
      return 'other';
  }
}

/**
 * Build the whole graph model from the current stores. Resolves links at
 * query time against the library, so renames stay correct without any
 * content rewrite. Pure computation over store state — safe inside useMemo.
 */
let modelCache: { key: string; model: GraphModel } | null = null;

/** Mentions per document, keyed by its exact text and the concept set. A model
 * rebuild usually touches one edited doc (or none), so unchanged documents
 * skip the per-concept scan entirely. */
const mentionCache = new Map<string, { text: string; signature: string; mentions: ConceptMention[] }>();
const MAX_MENTION_CACHE = 500;

function mentionsForDoc(doc: LinkDoc, concepts: ReturnType<typeof collectConcepts>, signature: string): ConceptMention[] {
  const cached = mentionCache.get(doc.path);
  if (cached && cached.text === doc.markdown && cached.signature === signature) {
    mentionCache.delete(doc.path);
    mentionCache.set(doc.path, cached);
    return cached.mentions;
  }
  const mentions = findMentions({ id: doc.path, text: doc.markdown }, concepts);
  mentionCache.delete(doc.path);
  mentionCache.set(doc.path, { text: doc.markdown, signature, mentions });
  while (mentionCache.size > MAX_MENTION_CACHE) {
    const oldest = mentionCache.keys().next().value;
    if (oldest === undefined) break;
    mentionCache.delete(oldest);
  }
  return mentions;
}

/** One graph computation per revision/workspace, shared by all note windows. */
export function getGraphModel(): GraphModel {
  const state = useGraph.getState();
  const canvas = useCanvas.getState();
  // Card titles and renames invalidate the model directly. Live note text is
  // deliberately excluded: notes save on a debounce and `refreshPath` bumps
  // the revision then, so keying on each keystroke would rebuild the whole
  // graph on every character while a card window is mounted.
  const cardKey = canvas.workspaces
    .map((workspace) => workspace.resources
      .filter((resource) => resource.type === 'card' || resource.mindmap)
      .map((resource) => `${resource.id}:${resource.title}`)
      .join(','))
    .join('|');
  const key = `${state.revision}|${canvas.activeWorkspaceId}|${cardKey}`;
  if (modelCache?.key === key) return modelCache.model;
  const model = computeGraph();
  modelCache = { key, model };
  return model;
}

export function computeGraph(): GraphModel {
  ensureIndex();
  const files = useLibrary.getState().files;
  const loaded = useLibrary.getState().loaded;
  // One lookup table instead of `files.find` per doc and per edge endpoint.
  const fileByPath = new Map(files.map((file) => [file.path, file]));

  const docs: LinkDoc[] = [
    ...sharedTextEntries()
      .filter(([, entry]) => entry.kind === 'note')
      .map(([path, entry]) => docFor(path, entry.text)),
    ...resourceDocs(),
  ];

  const index = buildLinkIndex(docs);
  const resolve = (target: string): string | null => {
    if (!loaded) return null;
    const file = resolveWikiLink(files, target);
    return file ? file.path : null;
  };
  const resolved = resolveLinks(index, resolve);

  // Automatic concept links: card titles act as concepts, mentions in any
  // indexed document become edges. Derived only — never written back.
  const concepts = collectConcepts(
    useCanvas.getState().workspaces.flatMap((workspace) =>
      workspace.resources
        .filter((resource) => resource.type === 'card' || resource.mindmap)
        .map((resource) => ({ id: resourceNodeId(workspace.id, resource), title: resource.title })),
    ).slice(0, 2000),
  );
  const conceptSignature = concepts.map((concept) => `${concept.id}\u0000${concept.key}`).join('\n');
  const autoMentions: ConceptMention[] = concepts.length === 0
    ? []
    : docs.flatMap((doc) => mentionsForDoc(doc, concepts, conceptSignature))
        .filter((mention) => mention.from !== mention.to);

  // Node metadata: kind + title for every node that ends up in the graph.
  const meta = new Map<string, { title: string; kind: GraphKind }>();
  for (const doc of docs) {
    const kind = (doc as { kind?: GraphKind }).kind;
    if (kind) {
      meta.set(doc.path, { title: doc.title, kind });
      continue;
    }
    const file = fileByPath.get(doc.path);
    meta.set(doc.path, file ? { title: docTitle(file), kind: kindForFile(file) } : { title: doc.title, kind: 'other' });
  }
  // Every card is a graph node even with an empty body — its title can be a
  // concept that notes mention, so it must be present to receive auto edges.
  for (const workspace of useCanvas.getState().workspaces) {
    for (const resource of workspace.resources) {
      if (resource.type !== 'card' && !resource.mindmap) continue;
      const id = resourceNodeId(workspace.id, resource);
      if (!meta.has(id)) meta.set(id, { title: resource.title, kind: 'card' });
    }
  }
  // Connector endpoints that carry no text (PDFs, books, images…).
  for (const edge of connectorEdges()) {
    for (const id of [edge.from, edge.to]) {
      if (meta.has(id)) continue;
      const file = fileByPath.get(id);
      if (file) {
        meta.set(id, { title: docTitle(file), kind: kindForFile(file) });
        continue;
      }
      if (id.startsWith('res:')) {
        const workspaceId = id.slice(4, id.indexOf('/', 4));
        const resourceId = id.slice(id.indexOf('/', 4) + 1);
        const workspace = useCanvas.getState().workspaces.find((candidate) => candidate.id === workspaceId);
        const resource = workspace?.resources.find((candidate) => candidate.id === resourceId);
        if (resource) {
          meta.set(id, { title: resource.title, kind: resource.type === 'card' ? 'card' : resource.type === 'article' ? 'article' : 'other' });
        }
      }
    }
  }

  const edges: GraphEdge[] = [
    ...[...resolved.outgoing.values()].flatMap((links) =>
      links
        .filter((link) => link.resolved && link.to !== link.from)
        .map((link) => ({ from: link.from, to: link.to, kind: 'link' as const })),
    ),
    ...connectorEdges(),
    ...autoMentions.map((mention) => ({
      from: mention.from,
      to: mention.to,
      kind: 'auto' as const,
      label: mention.label,
    })),
  ];

  // Surface concept mentions in the same backlink/outgoing panels as wiki links.
  for (const mention of autoMentions) {
    const link = { from: mention.from, to: mention.to, target: mention.label, resolved: true };
    const existing = resolved.backlinks.get(mention.to) ?? [];
    if (!existing.some((item) => item.from === mention.from && item.target === mention.label)) {
      resolved.backlinks.set(mention.to, [...existing, link]);
    }
    const outgoing = resolved.outgoing.get(mention.from) ?? [];
    if (!outgoing.some((item) => item.to === mention.to)) {
      resolved.outgoing.set(mention.from, [...outgoing, link]);
    }
  }

  const degrees = new Map<string, number>();
  const bump = (id: string) => degrees.set(id, (degrees.get(id) ?? 0) + 1);
  for (const edge of edges) {
    bump(edge.from);
    bump(edge.to);
  }

  const nodes: GraphNode[] = [...meta.entries()].map(([id, info]) => ({
    id,
    title: info.title,
    kind: info.kind,
    degree: degrees.get(id) ?? 0,
  }));

  return {
    nodes,
    edges,
    unresolved: resolved.unresolved,
    backlinks: resolved.backlinks,
    outgoing: resolved.outgoing,
    docs: new Map(docs.map((doc) => [doc.path, doc])),
  };
}

export const useGraph = create<GraphState>((set) => ({
  open: false,
  revision: 0,
  indexing: { done: 0, total: 0 },
  focus: null,
  show: (focus) => {
    set({ open: true, ...(focus !== undefined ? { focus } : {}) });
    ensureIndex();
    set((state) => ({ revision: state.revision + 1 }));
  },
  hide: () => set({ open: false }),
  setFocus: (focus) => set({ focus }),
}));

/** Rebuild the link index when files are added or removed from the library. */
export function invalidateLibraryIndex(): void {
  indexed = false;
  const valid = new Set(useLibrary.getState().files.map((file) => file.path));
  for (const [path] of sharedTextEntries()) {
    if (!valid.has(path)) deleteTextEntry(path);
  }
  for (const path of [...linksCache.keys()]) {
    if (!valid.has(path)) linksCache.delete(path);
  }
  useGraph.setState((state) => ({ revision: state.revision + 1 }));
}

/** Drop a path from the index (file deleted or moved) and bump the revision. */
export function forgetPath(path: string) {
  // The shared entry may already be gone if the search store forgot it first.
  const had = getTextEntry(path) !== undefined || linksCache.has(path);
  if (!had) return;
  deleteTextEntry(path);
  linksCache.delete(path);
  useGraph.setState((state) => ({ revision: state.revision + 1 }));
}

/** Re-index one file after a save and bump the revision. Called from
 * notes.save via a dynamic import (graph reads notes buffers statically). */
export function refreshPath(path: string) {
  const file = useLibrary.getState().files.find((candidate) => candidate.path === path);
  if (!file || !linkable(file)) return;
  const buffer = useNotes.getState().buffers[path];
  const markdown = buffer && buffer.status === 'ready' ? buffer.content : null;
  const finish = (text: string) => {
    const key = fileKey({ ...file, isExternal: isExternalPath(file.path) });
    setCache(path, key, { path, title: docTitle(file), markdown: text });
    useGraph.setState((state) => ({ revision: state.revision + 1 }));
  };
  if (markdown !== null) {
    finish(markdown);
    return;
  }
  void readDocumentText(path, 120_000)
    .then((text) => finish(text.text))
    .catch(() => undefined);
}

/** Open a graph node on the canvas: library files via the standard flow,
 * canvas resources by focusing them. */
export function openGraphNode(id: string): boolean {
  const setView = useApp.getState().setView;
  const canvas = useCanvas.getState();
  const file = useLibrary.getState().files.find((candidate) => candidate.path === id);
  if (file) {
    openFileOnCanvas(file);
    setView('canvas');
    return true;
  }
  if (id.startsWith('res:')) {
    const rest = id.slice(4);
    const workspaceId = rest.slice(0, rest.indexOf('/'));
    const resourceId = rest.slice(rest.indexOf('/') + 1);
    if (canvas.workspaces.some((workspace) => workspace.id === workspaceId && workspace.resources.some((resource) => resource.id === resourceId))) {
      canvas.focusResource(resourceId);
      setView('canvas');
      return true;
    }
  }
  return false;
}
