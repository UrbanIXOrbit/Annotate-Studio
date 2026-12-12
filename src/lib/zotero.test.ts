import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchZoteroItems, parseZoteroDeletedKeys, parseZoteroItem } from './zotero.ts';
import type { ZoteroSettings } from '@/store/settings';

const CONFIG: ZoteroSettings = {
  apiKey: 'test-key',
  libraryId: '1234567',
  libraryType: 'user',
  lastSyncAt: null,
  lastVersion: 0,
};

test('parseZoteroItem maps a journal article into a record', () => {
  const record = parseZoteroItem({
    key: 'ABC123',
    version: 42,
    data: {
      itemType: 'journalArticle',
      title: 'Attention Is All You Need',
      creators: [
        { creatorType: 'author', firstName: 'Ashish', lastName: 'Vaswani' },
        { creatorType: 'author', name: 'Google Research' },
        { creatorType: 'editor', firstName: 'Ed', lastName: 'Itor' },
      ],
      date: '2017-06-12',
      DOI: 'https://doi.org/10.48550/arXiv.1706.03762',
      publicationTitle: 'Advances in Neural Information Processing Systems',
      volume: '30',
      tags: [{ tag: 'ml' }, { tag: 'nlp' }, 'ml'],
      abstractNote: 'We propose the Transformer.',
    },
  });
  assert.ok(record);
  assert.equal(record.key, 'ABC123');
  assert.equal(record.version, 42);
  assert.equal(record.title, 'Attention Is All You Need');
  assert.deepEqual(record.authors, ['Ashish Vaswani', 'Google Research']);
  assert.deepEqual(record.editors, ['Ed Itor']);
  assert.equal(record.year, '2017');
  assert.equal(record.doi, '10.48550/arXiv.1706.03762');
  assert.equal(record.itemType, 'article');
  assert.deepEqual(record.tags, ['ml', 'nlp']);
  assert.equal(record.abstract, 'We propose the Transformer.');
});

test('parseZoteroItem skips attachments, notes, and keyless items', () => {
  assert.equal(parseZoteroItem({ key: 'X1', data: { itemType: 'attachment', title: 'PDF' } }), null);
  assert.equal(parseZoteroItem({ key: 'X2', data: { itemType: 'note', note: 'hi' } }), null);
  assert.equal(parseZoteroItem({ data: { itemType: 'book', title: 'No key' } }), null);
  assert.equal(parseZoteroItem(null), null);
  assert.equal(parseZoteroItem('junk'), null);
});

test('parseZoteroDeletedKeys accepts array and object payloads', () => {
  assert.deepEqual(parseZoteroDeletedKeys(['A', 'B']), ['A', 'B']);
  assert.deepEqual(parseZoteroDeletedKeys({ items: ['C', { key: 'D' }, 42] }), ['C', 'D']);
  assert.deepEqual(parseZoteroDeletedKeys({ nope: true }), []);
});

test('fetchZoteroItems paginates and tracks the library version', async () => {
  const original = globalThis.fetch;
  const mk = (i: number) => ({ key: `K${i}`, version: i + 1, data: { itemType: 'book', title: `Book ${i}` } });
  globalThis.fetch = (async (input: unknown) => {
    const url = new URL(String(input));
    const start = Number(url.searchParams.get('start') ?? '0');
    const page = Array.from({ length: start === 0 ? 100 : 50 }, (_, k) => mk(start + k));
    return {
      ok: true,
      status: 200,
      headers: { get: (name: string) => (name === 'Total-Results' ? '150' : name === 'Last-Modified-Version' ? '999' : null) },
      json: async () => page,
    };
  }) as typeof fetch;
  try {
    const { records, version } = await fetchZoteroItems(CONFIG, 0);
    assert.equal(records.length, 150);
    assert.equal(version, 999);
  } finally {
    globalThis.fetch = original;
  }
});

test('fetchZoteroItems reports a rejected API key clearly', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => ({
    ok: false,
    status: 403,
    headers: { get: () => null },
    json: async () => ({}),
  })) as typeof fetch;
  try {
    await assert.rejects(() => fetchZoteroItems(CONFIG, 0), /rejected the API key/);
  } finally {
    globalThis.fetch = original;
  }
});
