import type { PdfEngine } from '@embedpdf/models';
import { uid } from './utils.ts';

export type SharedPdfEngine = PdfEngine<Blob>;

const PROBE_PDF =
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 72 72]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';

let enginePromise: Promise<SharedPdfEngine> | null = null;

function wasmUrl(): string {
  return new URL('/pdfium.wasm', window.location.href).href;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function probe(engine: SharedPdfEngine): Promise<void> {
  const content = new TextEncoder().encode(PROBE_PDF).buffer as ArrayBuffer;
  const doc = await withTimeout(
    engine.openDocumentBuffer({ id: `probe-${uid()}`, content }).toPromise(),
    15000,
    'The PDF worker did not respond',
  );
  await engine.closeDocument(doc).toPromise().catch(() => undefined);
}

async function createEngine(): Promise<SharedPdfEngine> {
  const url = wasmUrl();
  let workerEngine: SharedPdfEngine | null = null;
  try {
    const { createPdfiumEngine } = await import('@embedpdf/engines/pdfium-worker-engine');
    workerEngine = createPdfiumEngine(url) as unknown as SharedPdfEngine;
    await probe(workerEngine);
    return workerEngine;
  } catch {
    try {
      workerEngine?.destroy?.();
    } catch {
      workerEngine = null;
    }
    const { createPdfiumEngine } = await import('@embedpdf/engines/pdfium-direct-engine');
    return (await createPdfiumEngine(url)) as unknown as SharedPdfEngine;
  }
}

export function getPdfEngine(): Promise<SharedPdfEngine> {
  if (!enginePromise) {
    enginePromise = createEngine();
    enginePromise.catch(() => {
      enginePromise = null;
    });
  }
  return enginePromise;
}

export interface ExtractedPdfText {
  text: string;
  pageCount: number;
  pagesRead: number;
  truncated: boolean;
}

export interface ExtractPdfOptions {
  /** OCR pages without a usable text layer. Defaults to true. */
  ocr?: boolean;
  languages?: string;
  signal?: AbortSignal;
  /** Called as scanned pages are OCR'd: (pages OCR'd so far, total pages). */
  onProgress?: (done: number, total: number) => void;
}

export async function extractPdfText(
  bytes: Uint8Array,
  maxChars = 60_000,
  options: ExtractPdfOptions = {},
): Promise<ExtractedPdfText> {
  const engine = await getPdfEngine();
  const content = bytes.slice().buffer as ArrayBuffer;
  const doc = await engine.openDocumentBuffer({ id: `extract-${uid()}`, content }).toPromise();
  try {
    const pageCount = doc.pageCount;
    const parts: string[] = [];
    let length = 0;
    let pagesRead = 0;
    let ocrDone = 0;
    const batchSize = 8;
    const clean = (text: string) => text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const aborted = () => {
      const error = new Error('OCR cancelled');
      error.name = 'AbortError';
      return error;
    };
    let ocrImageFn: ((source: Blob, opts?: { languages?: string; signal?: AbortSignal }) => Promise<string>) | null = null;
    const ocrPage = async (index: number): Promise<string> => {
      if (options.signal?.aborted) throw aborted();
      const page = doc.pages[index];
      if (!page) return '';
      if (!ocrImageFn) {
        ocrImageFn = (await import('./ocr')).ocrImage;
      }
      // ~300 DPI at print size: scale 4 ≈ 288 DPI on a 72dpi page box.
      const blob = await engine.renderPage(doc, page, { scaleFactor: 4, imageType: 'image/png' }).toPromise();
      const text = clean(await ocrImageFn(blob, { languages: options.languages, signal: options.signal }));
      ocrDone += 1;
      options.onProgress?.(ocrDone, pageCount);
      return text;
    };
    for (let start = 0; start < pageCount && length < maxChars; start += batchSize) {
      if (options.signal?.aborted) throw aborted();
      const indexes = Array.from({ length: Math.min(batchSize, pageCount - start) }, (_, i) => start + i);
      const chunk = await engine.extractText(doc, indexes).toPromise();
      const cleaned = clean(chunk);
      pagesRead = indexes[indexes.length - 1] + 1;
      const nonSpace = cleaned.replace(/\s/g, '').length;
      // Dense text batch: accept as-is (the fast path for ordinary PDFs).
      if (nonSpace >= 20 && cleaned.length >= indexes.length * 120) {
        parts.push(cleaned);
        length += cleaned.length;
        continue;
      }
      // Sparse or empty batch: go page by page so only genuinely scanned
      // pages are OCR'd; text-layer pages keep their extracted text.
      const { pageNeedsOcr } = await import('./ocr');
      for (const index of indexes) {
        if (length >= maxChars) break;
        if (options.signal?.aborted) throw aborted();
        const pageText = clean(await engine.extractText(doc, [index]).toPromise());
        let text = pageText;
        if (options.ocr !== false && pageNeedsOcr(pageText)) {
          try {
            text = await ocrPage(index);
          } catch (error) {
            if (options.signal?.aborted) throw aborted();
            text = '';
          }
        } else if (options.ocr !== false) {
          ocrDone += 1;
          options.onProgress?.(ocrDone, pageCount);
        }
        if (text) {
          parts.push(text);
          length += text.length;
        }
      }
    }
    const joined = parts.join('\n\n');
    const truncated = joined.length > maxChars || pagesRead < pageCount;
    return { text: joined.slice(0, maxChars), pageCount, pagesRead, truncated };
  } finally {
    await engine.closeDocument(doc).toPromise().catch(() => undefined);
  }
}

export function hasReadableText(text: string): boolean {
  const sample = text.trim().slice(0, 4000);
  if (sample.replace(/\s/g, '').length < 20) return false;
  let printable = 0;
  for (const char of sample) {
    if (char === '�') return false;
    if (char === '\n' || char === '\t' || char === '\r' || char >= ' ') printable += 1;
  }
  return printable / sample.length > 0.95;
}
