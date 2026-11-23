import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every icon-only control must expose an accessible name. */
function collect(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(path, out);
    else if (entry.name.endsWith('.tsx')) out.push(path);
  }
  return out;
}

test('icon-only buttons have an aria-label', () => {
  const unlabeled: string[] = [];
  const files = collect('src/components');

  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) && node.tagName.getText(ast) === 'button') {
        const attrs = node.attributes.properties;
        const className = attrs.find(
          (attr) => attr.name && attr.name.getText(ast) === 'className',
        );
        const value = className && ts.isJsxAttribute(className) ? className.initializer : undefined;
        const cls = value && ts.isStringLiteral(value) ? value.text : '';
        if ((cls.includes('icon-btn') || cls.includes('citation-icon-btn')) &&
            !attrs.some((attr) => attr.name && attr.name.getText(ast) === 'aria-label')) {
          const line = ast.getLineAndCharacterOfPosition(node.pos).line + 1;
          unlabeled.push(`${file}:${line}`);
        }
      }
      node.forEachChild(visit);
    };
    visit(ast);
  }

  assert.deepEqual(unlabeled, [], `Icon buttons without aria-label: ${unlabeled.join(', ')}`);
});
