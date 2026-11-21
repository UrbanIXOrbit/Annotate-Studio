import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filePathsFromDataTransfer, joinExternalPath, safeExternalName } from './external-paths.ts';

const transfer = (values: Record<string, string>): DataTransfer =>
  ({
    getData: (type: string) => values[type] ?? '',
  }) as unknown as DataTransfer;

test('recovers a macOS file URI from a drop', () => {
  const data = transfer({ 'text/uri-list': '# comment\nfile:///Users/me/Papers/My%20Paper.pdf\r\n' });
  assert.deepEqual(filePathsFromDataTransfer(data), ['/Users/me/Papers/My Paper.pdf']);
});

test('recovers a Windows drive file URI', () => {
  const data = transfer({ 'text/uri-list': 'file:///C:/Papers/Paper.pdf' });
  assert.deepEqual(filePathsFromDataTransfer(data), ['C:\\Papers\\Paper.pdf']);
});

test('plain text file URIs are accepted, duplicates and http links ignored', () => {
  const data = transfer({
    'text/uri-list': 'file:///tmp/a.pdf',
    'text/plain': 'file:///tmp/a.pdf\nhttps://example.com/b.pdf',
  });
  assert.deepEqual(filePathsFromDataTransfer(data), ['/tmp/a.pdf']);
});

test('no data yields no paths', () => {
  assert.deepEqual(filePathsFromDataTransfer(null), []);
  assert.deepEqual(filePathsFromDataTransfer(transfer({})), []);
});

test('joins paths with the platform separator and strips trailing slashes', () => {
  assert.equal(joinExternalPath('/Users/me/Drops/', 'a.pdf'), '/Users/me/Drops/a.pdf');
  assert.equal(joinExternalPath('C:\\Drops\\', 'a.pdf'), 'C:\\Drops\\a.pdf');
});

test('sanitizes unsafe file name characters', () => {
  assert.equal(safeExternalName('a/b:c*.pdf'), 'a_b_c_.pdf');
  assert.equal(safeExternalName(''), 'Untitled');
});
