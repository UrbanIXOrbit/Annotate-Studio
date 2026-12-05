/** Vector PDF export for the whole canvas: real text, connectors and frames from the export model. */

import { ColorTypes, type PDFDocument, type PDFPage, type RGB } from 'pdf-lib';
import { anchorPoint, connectorColor, connectorGeometry, sideNormal, type Side } from './connectors.ts';
import { collectCodePoints, drawRun, measure, prepareTypesetter, toRuns, type FontLoader, type TextStyle, type Typesetter } from './pdf-typeset.ts';
import { canvasBounds, type CanvasSvgData, type ExportBox } from './canvas-export.ts';

const MAX_SIDE = 12000;

function rgbOf(hex: string): RGB {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const int = Number.parseInt(full, 16);
  return { type: ColorTypes.RGB, red: ((int >> 16) & 255) / 255, green: ((int >> 8) & 255) / 255, blue: (int & 255) / 255 };
}

function lighten(hex: string, amount: number): RGB {
  const { red, green, blue } = rgbOf(hex);
  return { type: ColorTypes.RGB, red: red + (1 - red) * amount, green: green + (1 - green) * amount, blue: blue + (1 - blue) * amount };
}

const WHITE: RGB = { type: ColorTypes.RGB, red: 1, green: 1, blue: 1 };
const INK: RGB = rgbOf('#111827');
const MUTED: RGB = rgbOf('#64748B');
const PAPER: RGB = rgbOf('#F7F8FA');

/** Draw text with embedded fonts, clipping it to the available width. */
function drawFitted(
  page: PDFPage,
  type: Typesetter,
  text: string,
  x: number,
  y: number,
  size: number,
  color: RGB,
  maxWidth: number,
  style: TextStyle = {},
): void {
  let value = text;
  if (measure(type, value, size, style) > maxWidth) {
    while (value.length > 1 && measure(type, `${value}…`, size, style) > maxWidth) value = value.slice(0, -1);
    value = `${value}…`;
  }
  let cursor = x;
  for (const run of toRuns(type, value, style)) cursor += drawRun(page, type, run, cursor, y, size, color);
}

/** Build a vector PDF whose page is the board's bounding rectangle. */
export async function canvasPdf(data: CanvasSvgData, loadFont: FontLoader): Promise<{ bytes: Uint8Array; replacedChars: number }> {
  const lib = await import('pdf-lib');
  const pdf: PDFDocument = await lib.PDFDocument.create();
  const bounds = canvasBounds(data);
  const scale = Math.min(1, MAX_SIDE / Math.max(bounds.width, bounds.height));
  const pageWidth = Math.max(1, bounds.width * scale);
  const pageHeight = Math.max(1, bounds.height * scale);
  const page = pdf.addPage([pageWidth, pageHeight]);
  const X = (x: number) => (x - bounds.minX) * scale;
  const Y = (y: number) => pageHeight - (y - bounds.minY) * scale;
  const W = (value: number) => value * scale;

  const strings = [
    data.title ?? 'Canvas',
    ...data.resources.flatMap((resource) => [resource.title, resource.subtitle ?? '']),
    ...data.connectors.map((connector) => connector.label ?? ''),
    ...(data.groups ?? []).map((group) => group.title),
    ...(data.regions ?? []).map((region) => region.title),
  ];
  const type = await prepareTypesetter(pdf, loadFont, collectCodePoints(strings));

  if (bounds.empty) {
    drawFitted(page, type, data.title ?? 'Empty canvas', 24, pageHeight - 42, 16, MUTED, pageWidth - 48, {});
    const bytes = await pdf.save();
    return { bytes, replacedChars: type.replaced };
  }

  pdf.setTitle(data.title ?? 'Canvas');
  page.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: PAPER });

  const drawFrame = (box: ExportBox & { title: string; color: string }, header: boolean) => {
    page.drawRectangle({
      x: X(box.x), y: Y(box.y + box.height), width: W(box.width), height: W(box.height),
      color: lighten(box.color, 0.92), borderColor: rgbOf(box.color), borderWidth: 1.2,
      borderDashArray: [6, 5],
    });
    if (header) {
      page.drawRectangle({
        x: X(box.x), y: Y(box.y + 30), width: W(box.width), height: W(30),
        color: lighten(box.color, 0.82),
      });
    }
    drawFitted(page, type, box.title, X(box.x) + 8, Y(box.y + 19), 11, rgbOf(box.color), W(box.width) - 16, { bold: true });
  };

  for (const region of data.regions ?? []) drawFrame(region, false);
  for (const group of data.groups ?? []) drawFrame(group, true);

  const byId = new Map(data.resources.map((resource) => [resource.id, resource]));
  for (const connector of data.connectors) {
    const from = byId.get(connector.from);
    const to = byId.get(connector.to);
    if (!from || !to) continue;
    const color = rgbOf(connectorColor(connector.kind as Parameters<typeof connectorColor>[0]));
    const a = anchorPoint(from, connector.fromSide);
    const b = anchorPoint(to, connector.toSide);
    const geometry = connectorGeometry(a, connector.fromSide, b, connector.toSide, 10, connector.arrow);
    const n1 = sideNormal(connector.fromSide);
    const n2 = sideNormal(connector.toSide);
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const offset = Math.min(220, Math.max(36, distance * 0.45));
    const c1 = { x: a.x + n1.x * offset, y: a.y + n1.y * offset };
    const c2 = { x: b.x + n2.x * offset, y: b.y + n2.y * offset };
    const path = `M ${X(a.x)} ${Y(a.y)} C ${X(c1.x)} ${Y(c1.y)}, ${X(c2.x)} ${Y(c2.y)}, ${X(b.x)} ${Y(b.y)}`;
    page.drawSvgPath(path, { color, borderWidth: 1.6 });
    if (geometry.arrow) {
      const points = geometry.arrow.split(' ').map((pair) => {
        const [px, py] = pair.split(',').map(Number);
        return { x: px, y: py };
      });
      if (points.length === 3) {
        page.drawSvgPath(
          `M ${X(points[0].x)} ${Y(points[0].y)} L ${X(points[1].x)} ${Y(points[1].y)} L ${X(points[2].x)} ${Y(points[2].y)} Z`,
          { color, borderWidth: 1, borderColor: color },
        );
      }
    }
    if (connector.label) {
      const width = measure(type, connector.label, 9, {}) + 12;
      page.drawRectangle({
        x: X(geometry.mid.x) - W(width) / 2, y: Y(geometry.mid.y + 10), width: W(width), height: W(18),
        color: WHITE, borderColor: rgbOf('#E2E8F0'), borderWidth: 0.8,
      });
      drawFitted(page, type, connector.label, X(geometry.mid.x) - W(width) / 2 + 6, Y(geometry.mid.y + 4), 9, MUTED, W(width) - 12);
    }
  }

  for (const resource of [...data.resources].sort((a, b) => (a.z ?? 0) - (b.z ?? 0))) {
    const color = rgbOf(resource.color ?? '#3B82F6');
    const x = X(resource.x);
    const y = Y(resource.y + resource.height);
    const w = W(resource.width);
    const h = W(resource.height);
    page.drawRectangle({ x, y, width: w, height: h, color: WHITE, borderColor: color, borderWidth: 1.6 });
    page.drawRectangle({ x, y: y + h - W(5), width: w, height: W(5), color });
    drawFitted(page, type, resource.title, x + 10, y + h - W(24), 12, INK, w - 20, { bold: true });
    if (resource.subtitle) drawFitted(page, type, resource.subtitle, x + 10, y + h - W(42), 9, MUTED, w - 20);
  }

  const bytes = await pdf.save();
  return { bytes, replacedChars: type.replaced };
}
