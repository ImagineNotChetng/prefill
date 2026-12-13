/** Pure helpers for prints and doodles, kept apart from the browser-only code so they can be tested. */
import type { Stroke } from "./types";

export type FileKind = "image" | "video" | "audio" | "pdf" | "other";

const IMAGE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
const VIDEO = new Set(["video/mp4", "video/webm", "video/ogg", "video/quicktime"]);
const AUDIO = new Set(["audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4", "audio/webm", "audio/x-m4a", "audio/aac"]);

/** What a file is, from its type and name. Only these kinds are ever shown inline; SVG and HTML never are. */
export function fileKind(mime: string, name = ""): FileKind {
  const m = mime.toLowerCase();
  if (m === "application/pdf" || (!m && /\.pdf$/i.test(name))) return "pdf";
  if (IMAGE.has(m)) return "image";
  if (VIDEO.has(m)) return "video";
  if (AUDIO.has(m)) return "audio";
  return "other";
}

/** A readable size: 840 KB, 3.2 MB. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

const INK = [11, 11, 11];
const PAPER = [247, 246, 242];

/** Atkinson dithering in place: RGBA pixels become ink or paper. Exported for tests. */
export function atkinson(px: Uint8ClampedArray, w: number, h: number) {
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const spread = [
    [1, 0],
    [2, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
    [0, 2],
  ];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const old = lum[i];
      const ink = old < 128;
      const err = (old - (ink ? 0 : 255)) / 8;
      for (const [dx, dy] of spread) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < w && ny < h) lum[ny * w + nx] += err;
      }
      const c = ink ? INK : PAPER;
      px[i * 4] = c[0];
      px[i * 4 + 1] = c[1];
      px[i * 4 + 2] = c[2];
      px[i * 4 + 3] = 255;
    }
}

/** Strokes snap to a 2 px grid so they come out pixel-crisp, like the rest of prefill. */
export const GRID = 2;
export const LINE = 2;
const ERASE_PX = 10;

export const snap = (n: number) => Math.round(n / GRID) * GRID;

/** The SVG path for a stroke drawn on a page `width` pixels wide. Exported for tests. */
export function strokePath(s: Stroke, width: number): string {
  let d = "";
  for (let i = 0; i + 1 < s.pts.length; i += 2) d += `${i ? "L" : "M"}${snap(s.pts[i] * width)} ${snap(s.pts[i + 1])}`;
  // A single dot still shows as a dot.
  return s.pts.length === 2 ? `${d}h0.01` : d;
}

/** Whether any point of a stroke is within `r` pixels of (x, y). Exported for tests. */
export function touches(s: Stroke, width: number, x: number, y: number, r = ERASE_PX): boolean {
  for (let i = 0; i + 1 < s.pts.length; i += 2) if (Math.hypot(s.pts[i] * width - x, s.pts[i + 1] - y) <= r) return true;
  return false;
}


export const inks = { blue: "#5079cf", red: "#d95154", green: "#339572" };
