import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legacyProperties, normalizePropertyValue, sanitizeCardProperties } from './card-properties.ts';

test('sanitises per-card property definitions and values', () => {
  const props = sanitizeCardProperties([
    { id: 'a', name: ' Status ', type: 'select', options: ['To do', 'Done', 'To do'], colors: { Done: '#16A34A' }, value: 'Done' },
    { id: '', name: 'bad' },
    { id: 'b', name: 'Due', type: 'date', value: '2026-12-01' },
  ]);
  assert.equal(props.length, 2);
  assert.equal(props[0].name, 'Status');
  assert.deepEqual(props[0].options, ['To do', 'Done']);
  assert.equal(props[0].colors['Done'], '#16A34A');
  assert.equal(props[0].value, 'Done');
  assert.equal(props[1].value, '2026-12-01');
});

test('legacy property maps become per-card definitions', () => {
  const props = legacyProperties({ Author: 'Darwin', Year: '1859' });
  assert.deepEqual(props.map((p) => p.name), ['Author', 'Year']);
  assert.equal(props[0].value, 'Darwin');
  assert.equal(props[0].type, 'text');
});

test('validates values per property type', () => {
  const base = { id: 's', name: 'Status', options: ['Done'], colors: {}, value: '' };
  const select = { ...base, type: 'select' as const };
  assert.equal(normalizePropertyValue(select, 'Done'), 'Done');
  assert.equal(normalizePropertyValue(select, 'Nope'), '');
  const date = { ...base, type: 'date' as const };
  assert.equal(normalizePropertyValue(date, '2026-12-01'), '2026-12-01');
  assert.equal(normalizePropertyValue(date, 'tomorrow'), '');
  const num = { ...base, type: 'number' as const };
  assert.equal(normalizePropertyValue(num, '3.5'), '3.5');
  assert.equal(normalizePropertyValue(num, 'abc'), '');
});
