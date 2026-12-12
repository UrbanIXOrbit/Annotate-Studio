import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageMimeForExtension, OCR_PAGE_MIN_CHARS, scannedPageIndexes } from './ocr.ts';

test('scannedPageIndexes flags pages with too little text to be a text layer', () => {
  const full = 'word '.repeat(50);
  assert.deepEqual(scannedPageIndexes([full, '', 'short', full, '   \n  ']), [1, 2, 4]);
  assert.deepEqual(scannedPageIndexes([full]), []);
  assert.deepEqual(scannedPageIndexes([]), []);
});

test('scannedPageIndexes counts the threshold on non-whitespace characters', () => {
  const atThreshold = 'x'.repeat(OCR_PAGE_MIN_CHARS);
  const belowThreshold = 'x'.repeat(OCR_PAGE_MIN_CHARS - 1);
  assert.deepEqual(scannedPageIndexes([atThreshold, belowThreshold]), [1]);
});

test('imageMimeForExtension maps common extensions', () => {
  assert.equal(imageMimeForExtension('jpg'), 'image/jpeg');
  assert.equal(imageMimeForExtension('JPEG'), 'image/jpeg');
  assert.equal(imageMimeForExtension('png'), 'image/png');
  assert.equal(imageMimeForExtension('webp'), 'image/webp');
  assert.equal(imageMimeForExtension('tiff'), 'image/png');
});

test('estimateSkewAngle finds the correction for rotated text lines', async () => {
  const { estimateSkewAngle } = await import('./ocr.ts');
  const make = (skewDegrees: number) => {
    const width = 220;
    const height = 140;
    const luminance = new Uint8Array(width * height).fill(255);
    const slope = Math.tan((skewDegrees * Math.PI) / 180);
    for (const lineY of [25, 60, 95]) {
      for (let x = 15; x < width - 15; x++) {
        const y = Math.round(lineY + (x - width / 2) * slope);
        if (y >= 0 && y < height) luminance[y * width + x] = 0;
      }
    }
    return { luminance, width, height };
  };
  const straight = make(0);
  assert.ok(Math.abs(estimateSkewAngle(straight.luminance, straight.width, straight.height)) <= 1);
  const clockwise = make(5);
  const correction = estimateSkewAngle(clockwise.luminance, clockwise.width, clockwise.height);
  assert.ok(correction < 0 && Math.abs(correction + 5) <= 1.5, `expected ≈ -5, got ${correction}`);
  const counterClockwise = make(-7);
  const correction2 = estimateSkewAngle(counterClockwise.luminance, counterClockwise.width, counterClockwise.height);
  assert.ok(correction2 > 0 && Math.abs(correction2 - 7) <= 1.5, `expected ≈ 7, got ${correction2}`);
});
