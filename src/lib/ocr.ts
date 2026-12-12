'use client';

/**
 * OCR for scanned pages and images via Tesseract.js (WebAssembly, running in
 * a Web Worker). Worker, core, and language data are vendored under
 * public/ocr (see scripts/copy-ocr-assets.mjs), so this works offline under
 * the app's CSP with no CDN dependency. Only languages with vendored data
 * packs under public/ocr/lang are usable — currently English.
 */

interface OcrWorker {
  recognize(image: unknown): Promise<{ data: { text: string } }>;
  setParameters?(params: Record<string, string>): Promise<unknown>;
  terminate(): Promise<unknown>;
}

interface TesseractApi {
  createWorker(
    langs: string,
    oem: number,
    options: Record<string, unknown>,
  ): Promise<OcrWorker>;
}

export interface OcrOptions {
  /** Tesseract language code(s), e.g. 'eng'. Must have data under /ocr/lang. */
  languages?: string;
  signal?: AbortSignal;
  /** Straighten slightly skewed pages before recognizing. Defaults to true. */
  deskew?: boolean;
}

/**
 * Estimate the correction angle (degrees) that makes text rows horizontal,
 * by projection-profile scoring: at the correct angle, ink concentrates into
 * far fewer rows. Searches ±10° coarse, then refines ±1°. Returns 0 when
 * there is too little ink to judge. Pure math over a luminance array.
 */
export function estimateSkewAngle(luminance: ArrayLike<number>, width: number, height: number): number {
  const points: Array<[number, number]> = [];
  const total = width * height;
  const stride = Math.max(1, Math.floor(total / 20000));
  for (let i = 0; i < total; i += stride) {
    if (luminance[i] < 160) points.push([i % width, Math.floor(i / width)]);
    if (points.length >= 20000) break;
  }
  if (points.length < 200) return 0;
  const cx = width / 2;
  const cy = height / 2;
  const scoreAt = (degrees: number): number => {
    const rad = (degrees * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const buckets = new Float64Array(height);
    for (const [x, y] of points) {
      const row = Math.round((x - cx) * sin + (y - cy) * cos + cy);
      if (row >= 0 && row < height) buckets[row] += 1;
    }
    let score = 0;
    for (const count of buckets) score += count * count;
    return score;
  };
  let best = 0;
  let bestScore = -1;
  for (let angle = -10; angle <= 10; angle += 2) {
    const score = scoreAt(angle);
    if (score > bestScore) { bestScore = score; best = angle; }
  }
  for (const angle of [best - 1, best + 1]) {
    if (angle < -10 || angle > 10) continue;
    const score = scoreAt(angle);
    if (score > bestScore) { bestScore = score; best = angle; }
  }
  return best;
}

/** Rotate an image blob by the estimated correction angle, when skewed.
 * Falls back to the original blob on any failure. */
async function deskewedBlob(source: Blob): Promise<Blob> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return source;
  const bitmap = await createImageBitmap(source);
  try {
    const scale = Math.min(1, 800 / bitmap.width);
    const smallW = Math.max(1, Math.round(bitmap.width * scale));
    const smallH = Math.max(1, Math.round(bitmap.height * scale));
    const small = document.createElement('canvas');
    small.width = smallW;
    small.height = smallH;
    const smallCtx = small.getContext('2d', { willReadFrequently: true });
    if (!smallCtx) return source;
    smallCtx.drawImage(bitmap, 0, 0, smallW, smallH);
    const pixels = smallCtx.getImageData(0, 0, smallW, smallH).data;
    const luminance = new Uint8Array(smallW * smallH);
    for (let i = 0; i < luminance.length; i++) {
      luminance[i] = 0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2];
    }
    const angle = estimateSkewAngle(luminance, smallW, smallH);
    if (Math.abs(angle) < 1.5) return source;
    const rad = (angle * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const outW = Math.ceil(bitmap.width * cos + bitmap.height * sin);
    const outH = Math.ceil(bitmap.width * sin + bitmap.height * cos);
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    if (!ctx) return source;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate(rad);
    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    const rotated = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
    return rotated ?? source;
  } finally {
    bitmap.close?.();
  }
}

const workers = new Map<string, Promise<OcrWorker>>();
/** Recognitions are queued: one worker job at a time. */
let queue: Promise<unknown> = Promise.resolve();

/** Minimum non-whitespace characters for a page to count as having a text layer. */
export const OCR_PAGE_MIN_CHARS = 20;

/** Indexes of pages whose extracted text is too thin to be a real text layer. */
export function scannedPageIndexes(pageTexts: readonly string[]): number[] {
  const indexes: number[] = [];
  pageTexts.forEach((text, index) => {
    if (text.replace(/\s/g, '').length < OCR_PAGE_MIN_CHARS) indexes.push(index);
  });
  return indexes;
}

export function pageNeedsOcr(text: string): boolean {
  return text.replace(/\s/g, '').length < OCR_PAGE_MIN_CHARS;
}

async function loadApi(): Promise<TesseractApi> {
  // The package main entry (CommonJS): bundlers resolve its "browser" field
  // to the browser worker build. The prebuilt ESM dist is misparsed by
  // webpack ("export" outside a module), so it must not be imported.
  const mod = (await import('tesseract.js')) as unknown as {
    default?: TesseractApi;
  } & TesseractApi;
  const api = mod.default ?? mod;
  if (typeof api.createWorker !== 'function') throw new Error('Tesseract.js did not load');
  return api;
}

function getWorker(languages: string): Promise<OcrWorker> {
  let worker = workers.get(languages);
  if (!worker) {
    worker = (async () => {
      const api = await loadApi();
      // OEM 1 = LSTM_ONLY (the vendored cores are the LSTM variants). PSM 1
      // (auto page segmentation with OSD) handles 0/90/180/270° rotations.
      const created = await api.createWorker(languages, 1, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr/core',
        langPath: '/ocr/lang',
        cacheMethod: 'put',
      });
      await created.setParameters?.({ tessedit_pageseg_mode: '1' }).catch(() => undefined);
      return created;
    })();
    workers.set(languages, worker);
    worker.catch(() => {
      workers.delete(languages);
    });
  }
  return worker;
}

function abortError(): Error {
  const error = new Error('OCR cancelled');
  error.name = 'AbortError';
  return error;
}

/** Recognize one image (Blob, bytes, or canvas-ready source). Returns the
 * recognized text, trimmed. Jobs run sequentially; an aborted signal stops
 * queued work before it starts (an in-flight page finishes, its result is
 * discarded by the caller checking the signal between pages). */
export async function ocrImage(
  source: Blob | Uint8Array | ArrayBuffer,
  options: OcrOptions = {},
): Promise<string> {
  const languages = options.languages ?? 'eng';
  const run = async (): Promise<string> => {
    if (options.signal?.aborted) throw abortError();
    const worker = await getWorker(languages);
    if (options.signal?.aborted) throw abortError();
    let image: unknown = source;
    if (options.deskew !== false && source instanceof Blob) {
      try {
        image = await deskewedBlob(source);
      } catch {
        image = source;
      }
    }
    const { data } = await worker.recognize(image);
    return data.text.trim();
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

/** MIME type for an image file extension, for Blob construction. */
export function imageMimeForExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'bmp':
      return 'image/bmp';
    case 'avif':
      return 'image/avif';
    default:
      return 'image/png';
  }
}
