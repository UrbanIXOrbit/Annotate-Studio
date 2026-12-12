// Vendors the Tesseract.js worker, WASM core, and English language data into
// public/ocr/ so OCR works offline under the app's strict CSP (no CDN).
// Re-run after updating tesseract.js / @tesseract.js-data/eng:
//   npm run ocr:assets
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'ocr');
mkdirSync(join(out, 'core'), { recursive: true });
mkdirSync(join(out, 'lang'), { recursive: true });

const copies = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ...['lstm', 'simd-lstm', 'relaxedsimd-lstm'].flatMap((variant) => [
    [`node_modules/tesseract.js-core/tesseract-core-${variant}.js`, `core/tesseract-core-${variant}.js`],
    [`node_modules/tesseract.js-core/tesseract-core-${variant}.wasm`, `core/tesseract-core-${variant}.wasm`],
    [`node_modules/tesseract.js-core/tesseract-core-${variant}.wasm.js`, `core/tesseract-core-${variant}.wasm.js`],
  ]),
  ...['eng', 'deu', 'fra', 'spa'].map((lang) => [
    `node_modules/@tesseract.js-data/${lang}/4.0.0/${lang}.traineddata.gz`,
    `lang/${lang}.traineddata.gz`,
  ]),
];

for (const [from, to] of copies) {
  const source = join(root, from);
  if (!existsSync(source)) {
    console.error(`Missing ${from} — run npm install first.`);
    process.exit(1);
  }
  cpSync(source, join(out, to));
  console.log(`${from} -> public/ocr/${to}`);
}
