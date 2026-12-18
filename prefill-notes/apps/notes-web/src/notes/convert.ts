import { emptyDoc, serialize, TEXT_SIZES, type Doc, type El } from "./draw.ts";
import { plainText } from "./text.ts";

const GAP = 28;
const WIDTH = 560;

/** A text page as a board: each block (heading, paragraph, list) becomes a text box, stacked down the board. A copy; the page is untouched. */
export function textToDrawing(md: string, id: () => string = () => crypto.randomUUID()): string {
  const doc: Doc = emptyDoc();
  let y = 0;
  const blocks = md
    .replace(/^::(drawing|file)\[[^\]]*\]\s*$/gm, "")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  for (const raw of blocks) {
    const h = /^(#{1,3})\s+(.*)$/s.exec(raw);
    const size = h ? ((4 - h[1].length) as 1 | 2 | 3) : 1;
    const text = wrapLines(plainText(h ? h[2] : raw).replace(/\s*\n\s*/g, " ").trim() || plainText(raw), WIDTH, TEXT_SIZES[size - 1]);
    if (!text) continue;
    const el: El = { t: "text", id: id(), x: 0, y, text, size: h ? 3 : 1, bold: !!h };
    if (h && h[1].length > 1) (el as { size: number }).size = 2;
    doc.els.push(el);
    y += (text.split("\n").length * TEXT_SIZES[(el as { size: 1 | 2 | 3 }).size - 1] * 1.3) + GAP;
  }
  return serialize(doc);
}

function wrapLines(text: string, width: number, size: number): string {
  const per = Math.max(8, Math.floor(width / (size * 0.55)));
  const out: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    if (line && (line + " " + w).length > per) {
      out.push(line);
      line = w;
    } else line = line ? line + " " + w : w;
  }
  if (line) out.push(line);
  return out.join("\n");
}

/** A board as a text page: the page body is the drawing's words, top to bottom, then left to right, one paragraph each. */
export function drawingToText(doc: Doc, embedId?: string): string {
  const boxes = doc.els
    .flatMap((e) => (e.t === "box" ? [{ x: e.x, y: e.y, t: [e.title, e.sub].filter(Boolean).join(" — ") }] : e.t === "sticky" || e.t === "text" ? [{ x: e.x, y: e.y, t: e.text }] : e.t === "file" ? [{ x: e.x, y: e.y, t: `(file: ${e.name})` }] : []))
    .filter((b) => b.t.trim())
    .sort((a, b) => Math.round(a.y / 40) - Math.round(b.y / 40) || a.x - b.x);
  const parts = boxes.map((b) => b.t.replace(/\s*\n\s*/g, " ").trim());
  if (embedId) parts.unshift(`::drawing[${embedId}]`);
  return parts.join("\n\n");
}
