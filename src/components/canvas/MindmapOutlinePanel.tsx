'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import { activeWorkspace, useCanvas } from '@/store/canvas';
import { toast } from '@/store/toast';
import { confirmDialog } from '@/store/dialogs';
import { useOutlinePanel } from '@/store/outline-panel';
import { outlineEntries, type MindmapData } from '@/lib/mindmap-format';
import { descendants } from '@/lib/mindmap';
import { parseOutline, planOutlineChange } from '@/lib/mindmap-outline';

function currentData(rootId: string | null): MindmapData {
  const workspace = activeWorkspace(useCanvas.getState());
  const allEdges = workspace.connectors.map((c) => ({
    from: c.from, to: c.to, fromSide: c.fromSide, toSide: c.toSide,
  }));
  const scopedIds = rootId
    ? new Set([rootId, ...descendants(allEdges, rootId)])
    : new Set(workspace.resources.filter((r) => r.mindmap).map((r) => r.id));
  const nodeIds = new Set(workspace.resources.filter((r) => r.mindmap && scopedIds.has(r.id)).map((r) => r.id));
  return {
    boxes: workspace.resources
      .filter((r) => nodeIds.has(r.id))
      .map((r) => ({ id: r.id, x: r.x, y: r.y, width: r.width, height: r.height })),
    edges: workspace.connectors
      .filter((c) => nodeIds.has(c.from) && nodeIds.has(c.to))
      .map((c) => ({ from: c.from, to: c.to, fromSide: c.fromSide, toSide: c.toSide })),
    titles: new Map(workspace.resources.map((r) => [r.id, r.title])),
    colors: new Map(workspace.resources.map((r) => [r.id, r.color ?? '#3B82F6'])),
  };
}

function textFrom(data: MindmapData): string {
  return outlineEntries(data).map((entry) => `${'  '.repeat(entry.depth)}- ${entry.title}`).join('\n');
}

/** Indent or outdent the lines touched by the current selection. */
function indentSelection(text: string, start: number, end: number, outdent: boolean): { value: string; start: number; end: number } {
  const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndIndex = text.indexOf('\n', end);
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;
  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const delta = outdent ? -2 : 2;
  let firstChange = 0;
  let lastChange = 0;
  const changed = lines.map((line, index) => {
    if (outdent) {
      const remove = Math.min(2, line.length - line.trimStart().length);
      if (remove > 0) {
        if (index === 0) firstChange = -remove;
        lastChange = -remove;
        return line.slice(remove);
      }
    } else if (line.trim().length > 0) {
      if (index === 0) firstChange = 2;
      lastChange = 2;
      return '  ' + line;
    }
    return line;
  });
  const value = text.slice(0, lineStart) + changed.join('\n') + text.slice(lineEnd);
  return {
    value,
    start: Math.max(lineStart, start + firstChange),
    end: Math.max(start, end + lastChange),
  };
}

export default function MindmapOutlinePanel() {
  const open = useOutlinePanel((state) => state.open);
  const rootId = useOutlinePanel((state) => state.rootId);
  const close = useOutlinePanel((state) => state.close);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const connectors = useCanvas((state) => activeWorkspace(state).connectors);
  const signature = useMemo(
    () => resources.map((r) => `${r.id}:${r.title}:${r.mindmap ? 1 : 0}`).join('|') + '#' + connectors.map((c) => `${c.from}>${c.to}`).join('|'),
    [resources, connectors],
  );
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(textFrom(currentData(rootId)));
    setDirty(false);
    // Re-read the outline whenever the map changes underneath us.
  }, [open, signature, rootId]);

  if (!open) return null;

  const apply = async () => {
    const before = outlineEntries(currentData(rootId));
    const lines = parseOutline(draft);
    if (lines.length === 0 && before.length > 0) return;
    const change = planOutlineChange(
      before,
      lines,
      () => `mindmap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      (parent) => {
        if (!parent) return { fromSide: 'e', toSide: 'w' };
        return { fromSide: 'e', toSide: 'w' };
      },
    );
    if (change.deletes.length > 0) {
      const count = change.deletes.length;
      const ok = await confirmDialog({
        title: `Delete ${count} idea${count === 1 ? '' : 's'}?`,
        message: 'Removing a line from the outline removes the matching card and its connector from this mind map.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) {
        setDraft(textFrom(currentData(rootId)));
        setDirty(false);
        return;
      }
    }
    useCanvas.getState().applyOutlineChange(change);
    const changed = change.creates.length + change.renames.length + change.deletes.length + change.reparents.length;
    if (changed === 0) {
      toast.info('No changes to apply');
    } else {
      toast.success('Outline applied', `${change.creates.length} idea${change.creates.length === 1 ? '' : 's'} added`);
      const entries = outlineEntries(currentData(rootId));
      if (entries.length > 0) useCanvas.getState().fitToContent(entries.map((entry) => entry.id));
      close();
    }
    setDirty(false);
    setDraft(textFrom(currentData(rootId)));
  };

  return (
    <aside className="mindmap-outline-panel" data-canvas-ui onPointerDown={(event) => event.stopPropagation()}>
      <div className="outline-head">
        <strong>{rootId ? 'Outline' : 'All outlines'}</strong>
        <button type="button" className="icon-btn icon-btn-sm" onClick={close} title="Close outline" aria-label="Close outline">
          <X size={13} />
        </button>
      </div>
      <p className="outline-hint">Tab indents, Shift+Tab outdents. Changes apply together when you click Apply — removing a line deletes its idea (with confirmation).</p>
      <div className="outline-levels" aria-hidden>
        <span>1</span><span>2</span><span>3</span><span>4</span><span>5</span>
      </div>
      <textarea
        className="outline-editor"
        value={draft}
        spellCheck={false}
        onChange={(event) => { setDraft(event.target.value); setDirty(true); }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { apply(); return; }
          if (event.key === 'Tab') {
            event.preventDefault();
            const field = event.currentTarget;
            const next = indentSelection(draft, field.selectionStart, field.selectionEnd, event.shiftKey);
            setDraft(next.value);
            setDirty(true);
            requestAnimationFrame(() => {
              field.setSelectionRange(next.start, next.end);
            });
            return;
          }
          if (event.key === 'Enter') {
            // Continue the current indent level on the new line.
            event.preventDefault();
            const field = event.currentTarget;
            const cursor = field.selectionStart;
            const lineStart = draft.lastIndexOf('\n', Math.max(0, cursor - 1)) + 1;
            const indent = (draft.slice(lineStart, cursor).match(/^\s*/) ?? [''])[0];
            const value = draft.slice(0, cursor) + '\n' + indent + '- ' + draft.slice(cursor);
            setDraft(value);
            setDirty(true);
            requestAnimationFrame(() => {
              const at = cursor + 1 + indent.length + 2;
              field.setSelectionRange(at, at);
            });
          }
        }}
      />
      <div className="outline-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={apply} disabled={!dirty}>
          <Check size={13} /> Apply
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => { setDraft(textFrom(currentData(rootId))); setDirty(false); }}
          disabled={!dirty}
        >
          <RotateCcw size={13} /> Reset
        </button>
      </div>
    </aside>
  );
}
