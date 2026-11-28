/** Normalise CRLF and CR line endings to LF before comparing or exporting. */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}
