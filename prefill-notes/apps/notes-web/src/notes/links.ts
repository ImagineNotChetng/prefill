import type { Entry, Page } from "./types";

const ID = "[0-9a-fA-F-]{8,64}";

/** The pages a text page points to: with [[links]] and with embedded drawings. */
export function linksOf(body: string): Set<string> {
  const out = new Set<string>();
  for (const m of body.matchAll(new RegExp(`\\[\\[(${ID})\\|[^\\]\\n]*\\]\\]`, "g"))) out.add(m[1]);
  for (const m of body.matchAll(new RegExp(`^::drawing\\[(${ID})(?: h=\\d+)?\\]`, "gm"))) out.add(m[1]);
  return out;
}

/** The text pages that link to, or embed, this page. Drawings and PDFs hold no links. */
export function backlinks(pages: Iterable<Entry<Page>>, target: string): Entry<Page>[] {
  const out: Entry<Page>[] = [];
  for (const p of pages) {
    if (p.id === target || p.data.kind) continue;
    if (linksOf(p.data.body).has(target)) out.push(p);
  }
  return out.sort((a, b) => b.data.updated - a.data.updated);
}

/** A page link in the exported markdown: readable anywhere, no ids. */
export const exportLinks = (md: string) =>
  md.replace(new RegExp(`\\[\\[${ID}\\|([^\\]\\n]*)\\]\\]`, "g"), "[[$1]]").replace(new RegExp(`^::file\\[${ID}(?: link)?\\]\\s*$`, "gm"), "(attached file)");
