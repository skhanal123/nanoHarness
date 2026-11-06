// Every tool that can produce a lot of text funnels through these helpers so a
// single command can never blow up the model's context window.

export const MAX_LINES = 2000;
export const MAX_BYTES = 50 * 1024;

/** Keep the END of the text (errors and results usually live at the bottom). */
export function truncateTail(text: string, maxLines = MAX_LINES, maxBytes = MAX_BYTES): string {
  const lines = text.split("\n");
  const kept = lines.slice(-maxLines);
  while (kept.length > 1 && Buffer.byteLength(kept.join("\n")) > maxBytes) kept.shift();
  let out = kept.join("\n");
  if (Buffer.byteLength(out) > maxBytes) out = out.slice(-maxBytes); // one giant line
  if (kept.length === lines.length) return text;
  return `[truncated: showing the last ${kept.length} of ${lines.length} lines]\n${out}`;
}

/** Keep the START of the text (listings, search results, file heads). */
export function truncateHead(text: string, maxLines = MAX_LINES, maxBytes = MAX_BYTES): string {
  const lines = text.split("\n");
  const kept = lines.slice(0, maxLines);
  while (kept.length > 1 && Buffer.byteLength(kept.join("\n")) > maxBytes) kept.pop();
  let out = kept.join("\n");
  if (Buffer.byteLength(out) > maxBytes) out = out.slice(0, maxBytes); // one giant line
  if (kept.length === lines.length) return text;
  return `${out}\n[truncated: showing the first ${kept.length} of ${lines.length} lines]`;
}
