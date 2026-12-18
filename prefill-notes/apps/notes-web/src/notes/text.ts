/** Helpers over a page's markdown, used for search, word counts and export. */

/** The words of a markdown body without its syntax, for searching and snippets. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^::(drawing|file)\[[^\]]*\]\s*$/gm, "") // embedded drawings and files
    .replace(/\[\[[0-9a-fA-F-]{8,64}\|([^\]\n]*)\]\]/g, "$1") // a page link keeps its title
    .replace(/```[^\n]*\n?/g, "") // code fences
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // links and images keep their label
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/gm, "") // block markers
    .replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, "") // rules
    // inline marks go; an escaped character (\*) stays, minus its backslash
    .replace(/\\([\\`*_{}[\]()#+\-.!~|>])|(\*\*|__|~~|\*|`)/g, (_m, esc?: string) => esc ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordCount(markdown: string): number {
  const t = plainText(markdown);
  return t ? t.split(" ").length : 0;
}

/** A filename-safe version of a title. */
export function fileName(title: string): string {
  const base = title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").slice(0, 80).trim();
  return base || "Untitled";
}

/** Save text as a file the person downloads. Only ever called from a click. */
export function download(name: string, text: string, mime = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
