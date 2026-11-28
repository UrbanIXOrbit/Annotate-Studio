import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlineFrom, opmlFrom, svgFrom, type MindmapData } from './mindmap-format.ts';

const data: MindmapData = {
  boxes: [
    { id: 'root', x: 0, y: 0, width: 160, height: 60 },
    { id: 'a', x: 300, y: 0, width: 160, height: 60 },
    { id: 'b', x: 300, y: 100, width: 160, height: 60 },
  ],
  edges: [
    { from: 'root', to: 'a', fromSide: 'e', toSide: 'w' },
    { from: 'root', to: 'b', fromSide: 'e', toSide: 'w' },
  ],
  titles: new Map([['root', 'Main idea'], ['a', 'First & <idea>'], ['b', 'Second']]),
  colors: new Map([['root', '#3B82F6'], ['a', '#3B82F6'], ['b', '#3B82F6']]),
};

test('Markdown outline nests children under their root', () => {
  const outline = outlineFrom(data);
  assert.match(outline, /- Main idea\n  - First & <idea>\n  - Second/);
});

test('OPML escapes text and nests outlines', () => {
  const opml = opmlFrom(data);
  assert.match(opml, /<opml version="2\.0">/);
  assert.match(opml, /text="First &amp; &lt;idea&gt;"/);
  assert.match(opml, /<outline text="Main idea">/);
});

test('SVG export contains every node and connector path', () => {
  const svg = svgFrom(data);
  assert.match(svg, /<svg/);
  assert.equal((svg.match(/<rect/g) ?? []).length, 3);
  assert.equal((svg.match(/<path/g) ?? []).length, 2);
  assert.match(svg, /&lt;idea&gt;/);
});
