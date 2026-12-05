import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canvasSvg, type CanvasSvgData } from './canvas-export.ts';

const data: CanvasSvgData = {
  resources: [
    { id: 'a', type: 'card', title: 'Claim <A> & "B"', x: 100, y: 80, width: 320, height: 200, color: '#2563eb', subtitle: 'Page 4', z: 1 },
    { id: 'b', type: 'pdf', title: 'Source', x: 600, y: 120, width: 400, height: 300, z: 2 },
  ],
  connectors: [{ from: 'a', to: 'b', fromSide: 'e', toSide: 'w', arrow: true, kind: 'supports', label: 'backs it' }],
  groups: [{ id: 'g', title: 'Evidence', x: 60, y: 40, width: 1000, height: 420, color: '#16a34a' }],
  regions: [{ id: 'r', title: 'Main idea', x: 80, y: 60, width: 900, height: 380, color: '#7c3aed' }],
};

test('SVG escapes text and includes every resource', () => {
  const svg = canvasSvg(data);
  assert.ok(svg.includes('Claim &lt;A&gt; &amp; &quot;B&quot;'));
  assert.ok(svg.includes('Source'));
  assert.equal((svg.match(/<rect /g) ?? []).length > 4, true);
});

test('SVG includes connectors, arrowheads and labels', () => {
  const svg = canvasSvg(data);
  assert.ok(svg.includes('<path d="M '));
  assert.ok(svg.includes('<polygon points='));
  assert.ok(svg.includes('backs it'));
  assert.ok(svg.includes('stroke="#16a34a"')); // supports colour
});

test('SVG includes frames, regions and a padded viewBox', () => {
  const svg = canvasSvg(data);
  assert.ok(svg.includes('Evidence'));
  assert.ok(svg.includes('Main idea'));
  assert.match(svg, /viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
});

test('empty canvas produces a valid SVG', () => {
  const svg = canvasSvg({ resources: [], connectors: [] });
  assert.ok(svg.includes('Empty canvas'));
  assert.match(svg, /<\/svg>$/);
});
