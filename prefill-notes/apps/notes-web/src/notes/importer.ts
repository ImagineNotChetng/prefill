/** Turning a markdown file someone already has into a page. Runs in the browser; nothing is uploaded. */

/** The biggest single file we'll read, so a wrong pick (a video, a database) can't freeze the tab. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

const EXT = /\.(md|markdown|mdx|txt)$/i;
export const isImportable = (name: string) => EXT.test(name);

/** The title is the first `# heading` if the file opens with one, otherwise the file name. */
export function parseImport(fileName: string, text: string): { title: string; body: string } {
  const clean = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const fallback = fileName.replace(EXT, "").trim() || "Untitled";
  const m = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*\n+/.exec(clean + "\n");
  if (!m) return { title: fallback, body: clean.trim() };
  return { title: m[1].trim() || fallback, body: clean.slice(m[0].length).trim() };
}
