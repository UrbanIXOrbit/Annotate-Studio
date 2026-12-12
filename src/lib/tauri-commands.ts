import { invoke, type InvokeArgs } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export type FileType = 'Pdf' | 'Markdown' | 'Text' | 'Image' | 'Book' | 'Video' | 'Audio' | 'Document' | 'Unknown';

export interface StudyFile {
  id: string;
  name: string;
  path: string;
  file_type: FileType;
  size: number;
  created_at: string;
  modified_at: string;
}

export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessagePayload {
  role: ChatRole;
  content: string;
}

export interface AIResponse {
  content: string;
  provider: string;
  model: string;
  tokens_used?: number | null;
}

export interface ProviderInfo {
  id: string;
  type: string;
  model: string;
  endpoint?: string | null;
  active: boolean;
}

export type ReviewQuality = 'Again' | 'Hard' | 'Good' | 'Easy';

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  source_file?: string | null;
  source_context?: string | null;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  lapses?: number;
  next_review: string;
  created_at: string;
  last_reviewed?: string | null;
  last_quality?: ReviewQuality | null;
  collectionId?: string | null;
}

export interface RepetitionStats {
  total: number;
  due: number;
  mature: number;
  young: number;
  new_cards: number;
}

export interface StudyStats {
  total_study_minutes: number;
  today_study_minutes: number;
  pomodoro_sessions: number;
  today_pomodoro_sessions: number;
  flashcards_reviewed: number;
  today_flashcards_reviewed: number;
  exams_taken: number;
}

export interface CollectionEntry {
  id: string;
  name: string;
  description: string;
  created_at: string;
  review_period_days: number;
}

export interface GenerationProgress {
  request_id: string;
  current: number;
  total: number;
  preview: string;
  generated: number;
}

export type WriteTarget = { path: string } | { dir: string; name: string; unique?: boolean };

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message);
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

let exclusiveCommand: string | null = null;

export function reserveCommands(command: string | null): void {
  exclusiveCommand = command;
}

async function call<T>(command: string, args?: InvokeArgs): Promise<T> {
  if (!isTauri()) throw new Error('This feature needs the Annotate Studio desktop app.');
  if (exclusiveCommand !== null && command !== exclusiveCommand) {
    throw new Error('Annotate Studio is restoring a backup. Please wait a moment.');
  }
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new Error(errorMessage(error));
  }
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  throw new Error('Unexpected binary response');
}

export const listWorkspaceFiles = () => call<StudyFile[]>('list_workspace_files');
/** Metadata for a file at an absolute path outside the workspace, referenced in place. */
export const statExternalFile = (path: string) => call<StudyFile | null>('stat_external_file', { path });
export const pathExists = (path: string) => call<boolean>('path_exists', { path });
/** Remember a path the user chose through a dialog for future sessions. */
export const grantExternalPath = (path: string) => call<void>('grant_external_path', { path });

export interface FileFingerprint {
  size: number;
  modifiedAt: string;
  hash: string;
}
export const fileFingerprint = (path: string) => call<FileFingerprint>('file_fingerprint', { path });
export async function saveRecoveryFile(name: string, data: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(JSON.stringify({ name }));
  const frame = new Uint8Array(4 + header.length + data.length);
  new DataView(frame.buffer).setUint32(0, header.length, true);
  frame.set(header, 4);
  frame.set(data, 4 + header.length);
  return call<string>('save_recovery_file', frame);
}

export async function writeExternalCopy(path: string, data: Uint8Array): Promise<void> {
  const header = new TextEncoder().encode(JSON.stringify({ path }));
  const frame = new Uint8Array(4 + header.length + data.length);
  new DataView(frame.buffer).setUint32(0, header.length, true);
  frame.set(header, 4);
  frame.set(data, 4 + header.length);
  return call<void>('write_external_copy', frame);
}
/** Creates a note in an absolute folder on the user's device, without copying it into the workspace. */
export const createExternalNote = (directory: string, name: string, content: string) =>
  call<StudyFile>('create_external_note', { directory, name, content });
/** Renames a file at an absolute path in place. */
export const renameExternalFile = (path: string, newName: string) =>
  call<StudyFile>('rename_external_file', { path, newName });
export const readTextFile = (path: string) => call<string>('read_text_file', { path });

export interface NoteText {
  content: string;
  editable: boolean;
}

export const readNote = (path: string) => call<NoteText>('read_note', { path });
export const writeTextFile = (path: string, content: string) => call<StudyFile>('write_text_file', { path, content });
export const createNote = (name: string, content: string) => call<StudyFile>('create_note', { name, content });
export const renameWorkspaceFile = (path: string, newName: string) =>
  call<StudyFile>('rename_workspace_file', { path, newName });
export const deleteWorkspaceFile = (path: string) => call<void>('delete_workspace_file', { path });

export async function readFileBytes(path: string): Promise<Uint8Array> {
  return toBytes(await call<unknown>('read_file_bytes', { path }));
}

export async function writeFileBytes(target: WriteTarget, data: Uint8Array | ArrayBuffer): Promise<StudyFile> {
  const header = new TextEncoder().encode(JSON.stringify(target));
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const frame = new Uint8Array(4 + header.length + bytes.length);
  new DataView(frame.buffer).setUint32(0, header.length, true);
  frame.set(header, 4);
  frame.set(bytes, 4 + header.length);
  return call<StudyFile>('write_file_bytes', frame);
}

/** Save bytes back to a file the user selected outside the workspace. */
export async function writeExternalFileBytes(path: string, data: Uint8Array | ArrayBuffer): Promise<void> {
  const header = new TextEncoder().encode(JSON.stringify({ path }));
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const frame = new Uint8Array(4 + header.length + bytes.length);
  new DataView(frame.buffer).setUint32(0, header.length, true);
  frame.set(header, 4);
  frame.set(bytes, 4 + header.length);
  return call<void>('write_external_file_bytes', frame);
}

export const getDataDir = () => call<string>('get_data_dir');

/** Persisted search text. Only the raw fields are stored; derived lowercase
 * fields are rebuilt when the cache is loaded. */
export interface TextCacheEntry {
  key: string;
  doc: { path: string; kind: string; title: string; text: string; meta?: string };
}
export const loadTextCache = () => call<Record<string, TextCacheEntry> | null>('load_text_cache');
export const saveTextCache = (cache: Record<string, TextCacheEntry>) =>
  call<void>('save_text_cache', { cache });

export const loadWorkspaceScopes = () => call<unknown>('load_workspace_scopes');
export const saveWorkspaceScopes = (scopes: unknown) => call<void>('save_workspace_scopes', { scopes });
export interface SavedExternalRecording {
  path: string;
  name: string;
}
export const listAudioInputDevices = () => call<string[]>('list_audio_input_devices');
export const audioRecorderLevel = () => call<number>('audio_recorder_level');
export const startAudioRecording = (directory: string, name: string, deviceName?: string) =>
  call<string>('start_audio_recording', { directory, name, deviceName: deviceName ?? null });
export const setAudioRecordingPaused = (paused: boolean) =>
  call<void>('set_audio_recording_paused', { paused });
export const stopAudioRecording = (saveAs?: string) =>
  call<SavedExternalRecording>('stop_audio_recording', { saveAs: saveAs || null });
export interface FetchedWebPage {
  url: string;
  html: string;
}
export const fetchWebPage = (url: string) => call<FetchedWebPage>('fetch_web_page', { url });
export const loadCanvasState = () => call<unknown>('load_canvas_state');
export const saveCanvasState = (canvas: unknown) => call<void>('save_canvas_state', { canvas });
export const loadSettings = () => call<unknown>('load_settings');
export const saveSettings = (settings: unknown) => call<void>('save_settings', { settings });
export const loadExams = () => call<unknown[]>('load_exams');
export const saveExams = (exams: unknown[]) => call<void>('save_exams', { exams });
export const loadCollections = () => call<CollectionEntry[]>('load_collections');
export const saveCollections = (collections: CollectionEntry[]) => call<void>('save_collections', { collections });
export const loadChatSessions = () => call<unknown[]>('load_chat_sessions');
export const saveChatSessions = (sessions: unknown[]) => call<void>('save_chat_sessions', { sessions });
export const loadMotivationSessions = () => call<unknown[]>('load_motivation_sessions');
export const saveMotivationSessions = (sessions: unknown[]) => call<void>('save_motivation_sessions', { sessions });
/** Per-session persistence: only the changed session is written, not all. */
export const saveChatSession = (session: unknown) => call<void>('save_chat_session', { session });
export const deleteChatSession = (id: string) => call<void>('delete_chat_session', { id });
export const saveMotivationSession = (session: unknown) => call<void>('save_motivation_session', { session });
export const deleteMotivationSession = (id: string) => call<void>('delete_motivation_session', { id });

export const logStudyActivity = (activityType: string, label: string, durationSeconds: number, metadata?: string) =>
  call<void>('log_study_activity', { activityType, label, durationSeconds: Math.max(0, Math.round(durationSeconds)), metadata });
export const getStudyStats = () => call<StudyStats>('get_study_stats');
export interface StudyActivity {
  id: string;
  activity_type: string;
  label: string;
  duration_seconds: number;
  metadata: string | null;
  timestamp: string;
}
export const getRecentActivity = () => call<StudyActivity[]>('get_recent_activity');
export const clearStudyActivity = () => call<void>('clear_study_activity');


export const getFlashcards = () => call<Flashcard[]>('get_flashcards');
export const createFlashcard = (front: string, back: string, collectionId?: string | null, sourceFile?: string) =>
  call<Flashcard>('create_flashcard', { front, back, collectionId: collectionId ?? null, sourceFile });
export const updateFlashcard = (id: string, front: string, back: string, collectionId?: string | null) =>
  call<Flashcard>('update_flashcard', { id, front, back, collectionId: collectionId ?? null });
export const reviewFlashcard = (cardId: string, quality: ReviewQuality) => call<Flashcard>('review_flashcard', { cardId, quality });
export const deleteFlashcard = (cardId: string) => call<boolean>('delete_flashcard', { cardId });
export const deleteFlashcardsByCollection = (collectionId: string) =>
  call<number>('delete_flashcards_by_collection', { collectionId });
export interface ChatOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** Set to allow cancelling this request with cancelGeneration(id). */
  requestId?: string;
}

export const aiChat = (messages: ChatMessagePayload[], options: ChatOptions = {}) =>
  call<AIResponse>('ai_chat', {
    messages,
    model: options.model || null,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    requestId: options.requestId ?? null,
  });

export interface GenerateOptions {
  collectionId?: string | null;
  model?: string;
  instructions?: string;
  requestId?: string;
}

export const generateFlashcards = (content: string, sourceFile: string | undefined, options: GenerateOptions = {}) =>
  call<Flashcard[]>('generate_flashcards', {
    content,
    sourceFile,
    collectionId: options.collectionId ?? null,
    model: options.model || null,
    instructions: options.instructions || null,
    requestId: options.requestId ?? null,
  });

export const generateFlashcardsFromFile = (path: string, options: GenerateOptions = {}) =>
  call<Flashcard[]>('generate_flashcards_from_file', {
    path,
    collectionId: options.collectionId ?? null,
    model: options.model || null,
    instructions: options.instructions || null,
    requestId: options.requestId ?? null,
  });

export const cancelGeneration = (requestId?: string) => call<void>('cancel_generation', { requestId: requestId ?? null });

export function onGenerationProgress(handler: (progress: GenerationProgress) => void): Promise<UnlistenFn> {
  if (!isTauri()) return Promise.resolve(() => {});
  return listen<GenerationProgress>('flashcard-generation-progress', (event) => handler(event.payload));
}

export const getAIProviders = () => call<ProviderInfo[]>('get_ai_providers');
export const addAIProvider = (providerType: string, apiKey?: string, endpoint?: string, model?: string, makeDefault?: boolean) =>
  call<ProviderInfo[]>('add_ai_provider', {
    providerType,
    apiKey: apiKey || null,
    endpoint: endpoint || null,
    model: model || null,
    makeDefault: makeDefault ?? false,
  });
export const removeAIProvider = (providerType: string, model?: string) =>
  call<ProviderInfo[]>('remove_ai_provider', { providerType, model: model ?? null });
export const setDefaultAIProvider = (providerType: string, model?: string) =>
  call<ProviderInfo[]>('set_default_ai_provider', { providerType, model: model ?? null });
export const testAIProvider = (model?: string) => call<AIResponse>('test_ai_provider', { model: model || null });
export const checkOllama = (endpoint?: string) => call<boolean>('check_ollama', { endpoint: endpoint || null });

export const exportData = (outputPath: string, includeExternal = false) =>
  call<number>('export_data', { outputPath, includeExternal });
export const importData = (archivePath: string, externalDir?: string) =>
  call<number>('import_data', { archivePath, externalDir: externalDir ?? null });
export interface BackupInfo {
  includesExternalFiles: boolean;
  externalCount: number;
  version: number | null;
  createdAt: string | null;
}
export const inspectBackup = (archivePath: string) => call<BackupInfo>('inspect_backup', { archivePath });
export const createSnapshot = () => call<string>('create_snapshot');
export const getBackupsDir = () => call<string>('get_backups_dir');

// Books Manager - Virtual File System
export interface ExternalFileRef {
  path: string;
  name: string;
  extension: string;
  size: number;
  modified_at: string;
}

/** Per-path import result: success carries the ref, failure carries a reason. */
export interface ExternalImportOutcome {
  path: string;
  file: ExternalFileRef | null;
  error: string | null;
}

export const importExternalFiles = (paths: string[]) =>
  call<ExternalImportOutcome[]>('import_external_files', { paths });

/** Existence check for one referenced path (Books library verification). */
export interface ExternalFileStatus {
  path: string;
  exists: boolean;
}

export const externalFilesExist = (paths: string[]) =>
  call<ExternalFileStatus[]>('external_files_exist', { paths });
export const loadBooksState = () => call<unknown>('load_books_state');
// The Rust command's argument is `books_state`; the invoke key must be camelCase for it.
export const saveBooksState = (booksState: unknown) => call<void>('save_books_state', { booksState });
export const openExternalFile = (path: string) => call<void>('open_external_file', { path });
export const revealExternalFile = (path: string) => call<void>('reveal_external_file', { path });

export async function readExternalFileBytes(path: string): Promise<Uint8Array> {
  return toBytes(await call<unknown>('read_external_file_bytes', { path }));
}

export const allowVideoAsset = (path: string, isExternal: boolean) => call<string>('allow_video_asset', { path, isExternal });
export interface VideoPlayerInfo {
  id: string;
  name: string;
}
export const listVideoPlayers = () => call<VideoPlayerInfo[]>('list_video_players');
export const openVideoWithPlayer = (path: string, isExternal: boolean, playerId: string) =>
  call<void>('open_video_with_player', { path, isExternal, playerId });
export const isFfmpegAvailable = () => call<boolean>('is_ffmpeg_available');
export const convertVideoForPlayback = (path: string, isExternal: boolean) =>
  call<StudyFile>('convert_video_for_playback', { path, isExternal });

export const readBookAnnotationSet = (path: string, isExternal: boolean) =>
  call<unknown>('read_book_annotation_set', { path, isExternal });
export const writeBookAnnotationSet = (path: string, isExternal: boolean, annotationSet: unknown) =>
  call<void>('write_book_annotation_set', { path, isExternal, annotationSet });
