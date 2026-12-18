import { parse, textOf, toSvg } from "./draw";
import { plainText, wordCount } from "./text";
import { parsePdf, type PdfMark } from "./files";
import { exportLinks } from "./links";
import type { Page } from "./types";

export const isCanvas = (p: Page) => p.kind === "canvas";
export const isPdfPage = (p: Page) => p.kind === "pdf";

/** The words a person marked or wrote on a PDF: highlighted text and notes, for search and export. */
export const marksText = (m: PdfMark[]) => m.flatMap((x) => (x.t === "hl" ? [x.text ?? ""] : x.t === "note" ? [x.text] : [])).filter(Boolean);

/** Searchable words: a text page's markdown without syntax, or the labels in a drawing. */
export const searchText = (p: Page) => (isPdfPage(p) ? marksText(parsePdf(p.body).marks).join(" ") : isCanvas(p) ? textOf(parse(p.body)).replace(/\s+/g, " ").trim() : plainText(p.body));

export const wordsIn = (p: Page) => (isPdfPage(p) ? wordCount(marksText(parsePdf(p.body).marks).join(" ")) : isCanvas(p) ? wordCount(textOf(parse(p.body))) : wordCount(p.body));

/** What exporting this page produces: markdown for text, an SVG for a drawing. */
export function exportOf(p: Page, image?: (blob: string) => string | undefined): { ext: string; mime: string; text: string } {
  if (isPdfPage(p)) {
    const marks = parsePdf(p.body).marks.filter((m) => m.t !== "ink").sort((a, b) => a.page - b.page);
    const lines = marks.map((m) => `- p. ${m.page + 1}: ${m.t === "hl" ? `"${(m.text ?? "").trim()}"` : (m as { text: string }).text}`);
    return { ext: "md", mime: "text/markdown", text: `# ${p.title || "Untitled"}\n\nHighlights and notes\n\n${lines.join("\n") || "(none yet)"}\n` };
  }
  if (isCanvas(p)) return { ext: "svg", mime: "image/svg+xml", text: toSvg(parse(p.body), 24, image) };
  return { ext: "md", mime: "text/markdown", text: `# ${p.title || "Untitled"}\n\n${exportLinks(p.body)}\n` };
}

export const pageIcon = (p: Page): "canvas" | "file" => (isCanvas(p) ? "canvas" : "file");
