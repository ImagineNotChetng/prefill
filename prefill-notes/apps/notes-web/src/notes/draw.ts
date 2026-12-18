/**
 * The model behind a canvas page: a flat list of drawn elements (boxes, arrows, pen strokes,
 * text, sticky notes, images) in paint order. It is stored as JSON inside the page body, so it is
 * encrypted like everything else. Everything here is pure, so it can be tested without a browser.
 */
export type Side = "top" | "right" | "bottom" | "left";
export type BoxStyle = "plain" | "dark" | "dashed";
export type Shape = "rect" | "ellipse" | "diamond";
export type Weight = 1 | 2 | 4;
/** Colours are #rrggbb; absent means the theme's ink (or paper, for a fill). */
export const PALETTE = ["#e03131", "#f08c00", "#2f9e44", "#1971c2", "#6741d9", "#c2255c"] as const;
export const TINTS = ["#ffc9c9", "#ffec99", "#b2f2bb", "#a5d8ff", "#d0bfff", "#fcc2d7"] as const;
const HEX = /^#[0-9a-fA-F]{6}$/;
/** On every element: a group it belongs to, and whether it is locked in place. */
type Common = { group?: string; locked?: boolean };

/** One end of an arrow: a free point, or glued to a side of another element. */
export type End = { x: number; y: number; to?: string; side?: Side };

export type Box = Common & { t: "box"; id: string; x: number; y: number; w: number; h: number; title: string; sub: string; style: BoxStyle; shape?: Shape; color?: string; fill?: string; weight?: Weight };
export type Sticky = Common & { t: "sticky"; id: string; x: number; y: number; w: number; h: number; text: string };
export type Label = Common & { t: "text"; id: string; x: number; y: number; text: string; size: 1 | 2 | 3; bold: boolean; color?: string };
/** A pen stroke: flat x,y pairs. */
export type Pen = Common & { t: "pen"; id: string; pts: number[]; color?: string; weight?: Weight };
export type Arrow = Common & { t: "arrow"; id: string; a: End; b: End; label: string; dashed: boolean; head: boolean; straight?: boolean; color?: string; weight?: Weight };
/** An image on the board. The pixels live in their own record (`blob`), so the drawing stays small. */
export type Pic = Common & { t: "image"; id: string; x: number; y: number; w: number; h: number; blob: string };
/** A file on the board (a PDF, a video, anything): a card that opens it. The bytes are their own record. */
export type FileCard = Common & { t: "file"; id: string; x: number; y: number; w: number; h: number; blob: string; name: string; mime: string; /** Shown in place (picture, video, sound, PDF) rather than as a one-line card. */ embed?: boolean };
export type El = Box | Sticky | Label | Pen | Arrow | Pic | FileCard;
export type Doc = { v: 1; els: El[] };

export type Rect = { x: number; y: number; w: number; h: number };
export type Pt = { x: number; y: number };
export type View = { x: number; y: number; k: number };

export const GRID = 8;
export const MIN_K = 0.2;
export const MAX_K = 3;
export const TEXT_SIZES = [13, 16, 22] as const;
const STUB = 24;

export const emptyDoc = (): Doc => ({ v: 1, els: [] });
export const snap = (n: number) => Math.round(n / GRID) * GRID;
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// ── reading and writing

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, -1e6, 1e6) : d);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const SIDES = new Set(["top", "right", "bottom", "left"]);

function readEnd(v: any): End {
  const e: End = { x: num(v?.x), y: num(v?.y) };
  if (typeof v?.to === "string") e.to = v.to.slice(0, 64);
  if (SIDES.has(v?.side)) e.side = v.side;
  return e;
}

/** Defensive: anything that isn't a drawing becomes an empty one, bad elements are dropped. */
export function parse(body: string): Doc {
  let raw: any;
  try {
    raw = JSON.parse(body);
  } catch {
    return emptyDoc();
  }
  if (!raw || !Array.isArray(raw.els)) return emptyDoc();
  const seen = new Set<string>();
  const els: El[] = [];
  for (const v of raw.els) {
    if (!v || typeof v.id !== "string" || !v.id || v.id.length > 64 || seen.has(v.id)) continue;
    const id = v.id as string;
    let el: El | null = null;
    switch (v.t) {
      case "box":
        el = { t: "box", id, x: num(v.x), y: num(v.y), w: clamp(num(v.w, 160), 24, 5000), h: clamp(num(v.h, 72), 24, 5000), title: str(v.title), sub: str(v.sub), style: v.style === "dark" || v.style === "dashed" ? v.style : "plain" };
        break;
      case "sticky":
        el = { t: "sticky", id, x: num(v.x), y: num(v.y), w: clamp(num(v.w, 240), 64, 5000), h: clamp(num(v.h, 112), 48, 5000), text: str(v.text) };
        break;
      case "text":
        el = { t: "text", id, x: num(v.x), y: num(v.y), text: str(v.text), size: v.size === 1 || v.size === 3 ? v.size : 2, bold: v.bold === true };
        break;
      case "pen":
        if (Array.isArray(v.pts) && v.pts.length >= 4) el = { t: "pen", id, pts: v.pts.map((n: unknown) => num(n)).filter((_: number, i: number, a: number[]) => i < a.length - (a.length % 2)) };
        break;
      case "arrow":
        el = { t: "arrow", id, a: readEnd(v.a), b: readEnd(v.b), label: str(v.label), dashed: v.dashed === true, head: v.head !== false };
        break;
      case "file":
        if (typeof v.blob === "string" && v.blob) el = { t: "file", id, x: num(v.x), y: num(v.y), w: clamp(num(v.w, 240), 120, 2000), h: clamp(num(v.h, 32), 28, 2000), blob: v.blob.slice(0, 64), name: str(v.name).slice(0, 200), mime: str(v.mime).slice(0, 100), ...(v.embed === true ? { embed: true } : {}) };
        break;
      case "image":
        if (typeof v.blob === "string" && v.blob) el = { t: "image", id, x: num(v.x), y: num(v.y), w: clamp(num(v.w, 200), 16, 50000), h: clamp(num(v.h, 150), 16, 50000), blob: v.blob.slice(0, 64) };
        break;
    }
    if (el) {
      const x = el as El & { color?: string; fill?: string; weight?: Weight; shape?: Shape; group?: string; locked?: boolean; straight?: boolean };
      if (typeof v.color === "string" && HEX.test(v.color) && el.t !== "sticky" && el.t !== "image" && el.t !== "file") x.color = v.color;
      if (typeof v.fill === "string" && HEX.test(v.fill) && el.t === "box") x.fill = v.fill;
      if ((v.weight === 1 || v.weight === 4) && (el.t === "box" || el.t === "pen" || el.t === "arrow")) x.weight = v.weight;
      if ((v.shape === "ellipse" || v.shape === "diamond") && el.t === "box") x.shape = v.shape;
      if (v.straight === true && el.t === "arrow") x.straight = true;
      if (typeof v.group === "string" && v.group) x.group = v.group.slice(0, 64);
      if (v.locked === true) x.locked = true;
      seen.add(id);
      els.push(el);
    }
  }
  return { v: 1, els };
}

export const serialize = (d: Doc): string => JSON.stringify(d);
export const byId = (d: Doc, id: string | undefined): El | undefined => (id ? d.els.find((e) => e.id === id) : undefined);

// ── geometry

export const rectOf = (e: El): Rect | null => (e.t === "box" || e.t === "sticky" || e.t === "image" || e.t === "file" ? { x: e.x, y: e.y, w: e.w, h: e.h } : null);

export function anchor(r: Rect, side: Side): Pt {
  switch (side) {
    case "top": return { x: r.x + r.w / 2, y: r.y };
    case "bottom": return { x: r.x + r.w / 2, y: r.y + r.h };
    case "left": return { x: r.x, y: r.y + r.h / 2 };
    case "right": return { x: r.x + r.w, y: r.y + r.h / 2 };
  }
}

/**
 * Which side of a rectangle an arrow end belongs on. Near an edge (or just outside one) it is the
 * edge the point is closest to. Deep inside the shape the point says nothing, so the side that faces
 * `from` (where the arrow comes from) wins, and with no `from` the direction from the centre does.
 */
export function nearestSide(r: Rect, p: Pt, from?: Pt): Side {
  const gap: [Side, number][] = [["left", p.x - r.x], ["right", r.x + r.w - p.x], ["top", p.y - r.y], ["bottom", r.y + r.h - p.y]];
  const [side, depth] = gap.reduce((a, b) => (b[1] < a[1] ? b : a));
  if (depth < Math.min(r.w, r.h) * 0.25) return side;
  const q = from ?? p;
  const dx = (q.x - (r.x + r.w / 2)) / (r.w / 2 || 1);
  const dy = (q.y - (r.y + r.h / 2)) / (r.h / 2 || 1);
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "bottom" : "top";
}

/** Where an arrow end really is: on its glued element if there is one, else where it was left. */
export function endPoint(d: Doc, e: End): Pt & { side?: Side } {
  const target = byId(d, e.to);
  const r = target && rectOf(target);
  if (r && e.side) return { ...anchor(r, e.side), side: e.side };
  return { x: e.x, y: e.y, side: undefined };
}

const NORMAL: Record<Side, [number, number]> = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

function clean(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    const prev = out[out.length - 2];
    if (last && prev && ((prev.x === last.x && last.x === p.x) || (prev.y === last.y && last.y === p.y))) out.pop();
    out.push(p);
  }
  return out;
}

/** Right-angled path from a to b. Leaves and arrives square to the sides it is glued to. */
export function route(a: Pt, sa: Side | undefined, b: Pt, sb: Side | undefined): Pt[] {
  const dot = (p: Pt, n: [number, number]) => p.x * n[0] + p.y * n[1];
  const pts: Pt[] = [a];
  let p = a;
  let q = b;
  let tail: Pt | null = null;
  if (sa && dot({ x: b.x - a.x, y: b.y - a.y }, NORMAL[sa]) <= 0) pts.push((p = { x: a.x + NORMAL[sa][0] * STUB, y: a.y + NORMAL[sa][1] * STUB }));
  if (sb && dot({ x: a.x - b.x, y: a.y - b.y }, NORMAL[sb]) <= 0) tail = q = { x: b.x + NORMAL[sb][0] * STUB, y: b.y + NORMAL[sb][1] * STUB };
  const ah = sa ? sa === "left" || sa === "right" : Math.abs(q.x - p.x) >= Math.abs(q.y - p.y);
  const bh = sb ? sb === "left" || sb === "right" : !ah;
  if (ah && !bh) pts.push({ x: q.x, y: p.y });
  else if (!ah && bh) pts.push({ x: p.x, y: q.y });
  else if (ah) {
    const mx = Math.round((p.x + q.x) / 2);
    pts.push({ x: mx, y: p.y }, { x: mx, y: q.y });
  } else {
    const my = Math.round((p.y + q.y) / 2);
    pts.push({ x: p.x, y: my }, { x: q.x, y: my });
  }
  if (tail) pts.push(tail);
  pts.push(b);
  return clean(pts);
}

export function arrowPath(d: Doc, a: Arrow): Pt[] {
  const s = endPoint(d, a.a);
  const e = endPoint(d, a.b);
  if (a.straight) return [{ x: s.x, y: s.y }, { x: e.x, y: e.y }];
  return route({ x: s.x, y: s.y }, s.side, { x: e.x, y: e.y }, e.side);
}

/** An SVG path through the points with each corner rounded off (radius `r`, less on short segments). */
export function roundedPath(pts: Pt[], r = 10): string {
  if (!pts.length) return "";
  const f = (n: number) => Math.round(n * 100) / 100;
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
    const l1 = Math.hypot(p1.x - p0.x, p1.y - p0.y), l2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const k = Math.min(r, l1 / 2, l2 / 2);
    if (k < 0.5) {
      d += `L${f(p1.x)} ${f(p1.y)}`;
      continue;
    }
    d += `L${f(p1.x + ((p0.x - p1.x) / l1) * k)} ${f(p1.y + ((p0.y - p1.y) / l1) * k)}Q${f(p1.x)} ${f(p1.y)} ${f(p1.x + ((p2.x - p1.x) / l2) * k)} ${f(p1.y + ((p2.y - p1.y) / l2) * k)}`;
  }
  const last = pts[pts.length - 1];
  return pts.length > 1 ? `${d}L${f(last.x)} ${f(last.y)}` : d;
}

/** A smooth curve through a hand-drawn stroke: quadratic curves between the midpoints of its samples. */
export function smoothPath(pts: Pt[]): string {
  if (!pts.length) return "";
  const f = (n: number) => Math.round(n * 100) / 100;
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) d += `Q${f(pts[i].x)} ${f(pts[i].y)} ${f((pts[i].x + pts[i + 1].x) / 2)} ${f((pts[i].y + pts[i + 1].y) / 2)}`;
  const last = pts[pts.length - 1];
  return pts.length > 1 ? `${d}L${f(last.x)} ${f(last.y)}` : d;
}

/** An open "V" arrowhead at the end of a path, as a stroked path (empty when the path has no direction). */
export function arrowHead(pts: Pt[], weight = 2): string {
  if (pts.length < 2) return "";
  const a = pts[pts.length - 1];
  let q = pts[pts.length - 2];
  for (let i = pts.length - 2; i >= 0 && Math.hypot(a.x - q.x, a.y - q.y) < 1; i--) q = pts[i];
  const ang = Math.atan2(a.y - q.y, a.x - q.x);
  const s = 11 + weight * 1.5;
  const wing = (da: number) => `${Math.round((a.x - s * Math.cos(ang + da)) * 100) / 100} ${Math.round((a.y - s * Math.sin(ang + da)) * 100) / 100}`;
  return `M${wing(0.5)}L${Math.round(a.x * 100) / 100} ${Math.round(a.y * 100) / 100}L${wing(-0.5)}`;
}

/** Midpoint of the longest segment, where an arrow's label sits. */
export function labelPoint(pts: Pt[]): Pt {
  let best = { len: -1, p: pts[0] ?? { x: 0, y: 0 } };
  for (let i = 1; i < pts.length; i++) {
    const len = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
    if (len > best.len) best = { len, p: { x: (pts[i].x + pts[i - 1].x) / 2, y: (pts[i].y + pts[i - 1].y) / 2 } };
  }
  return best.p;
}

export type Measure = (text: string, size: number, bold: boolean) => { w: number; h: number };
/** A rough text size for places with no DOM (tests, export); the board measures for real. */
export const estimate: Measure = (text, size, bold) => {
  const lines = text.split("\n");
  return { w: Math.max(...lines.map((l) => l.length), 1) * size * (bold ? 0.62 : 0.56), h: lines.length * size * 1.35 };
};

export function boundsOf(d: Doc, e: El, measure: Measure = estimate): Rect {
  const r = rectOf(e);
  if (r) return r;
  if (e.t === "text") {
    const m = measure(e.text || " ", TEXT_SIZES[e.size - 1], e.bold);
    return { x: e.x, y: e.y, w: m.w, h: m.h };
  }
  const pts: Pt[] = e.t === "pen" ? e.pts.reduce<Pt[]>((o, n, i, a) => (i % 2 ? o : (o.push({ x: n, y: a[i + 1] }), o)), []) : arrowPath(d, e as Arrow);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function contentBounds(d: Doc, ids?: Iterable<string>, measure?: Measure): Rect | null {
  const want = ids ? new Set(ids) : null;
  const rs = d.els.filter((e) => !want || want.has(e.id)).map((e) => boundsOf(d, e, measure));
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}

const hits = (a: Rect, b: Rect) => a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;

/** Elements touching a rectangle (for marquee selection). */
export const within = (d: Doc, r: Rect, measure?: Measure): string[] => d.els.filter((e) => !e.locked && hits(boundsOf(d, e, measure), r)).map((e) => e.id);

function distToPath(pts: Pt[], p: Pt): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = dx || dy ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return pts.length === 1 ? Math.hypot(p.x - pts[0].x, p.y - pts[0].y) : best;
}

/** The topmost element under a point; `tol` is the grab distance for thin things (in canvas units). */
export function hit(d: Doc, p: Pt, tol: number, measure?: Measure): string | null {
  for (let i = d.els.length - 1; i >= 0; i--) {
    const e = d.els[i];
    if (e.locked) continue;
    if (e.t === "arrow") {
      if (distToPath(arrowPath(d, e), p) <= tol) return e.id;
    } else if (e.t === "pen") {
      const pts: Pt[] = [];
      for (let j = 0; j + 1 < e.pts.length; j += 2) pts.push({ x: e.pts[j], y: e.pts[j + 1] });
      if (distToPath(pts, p) <= tol) return e.id;
    } else {
      const r = boundsOf(d, e, measure);
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return e.id;
    }
  }
  return null;
}

/** A side of a gluable element near a point, for snapping an arrow end onto it. */
export function glue(d: Doc, p: Pt, reach: number, skip?: string, from?: Pt): { to: string; side: Side } | null {
  for (let i = d.els.length - 1; i >= 0; i--) {
    const e = d.els[i];
    const r = rectOf(e);
    if (!r || e.id === skip) continue;
    if (p.x >= r.x - reach && p.x <= r.x + r.w + reach && p.y >= r.y - reach && p.y <= r.y + r.h + reach) return { to: e.id, side: nearestSide(r, p, from) };
  }
  return null;
}

/** Ramer–Douglas–Peucker: thin out a pen stroke without changing its shape much. */
export function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const dd = distToPath([pts[0], pts[pts.length - 1]], pts[i]);
    if (dd > far) (far = dd), (at = i);
  }
  if (far <= eps) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)];
}

// ── the view (pan and zoom)

export function zoomAt(v: View, k: number, px: number, py: number): View {
  const nk = clamp(k, MIN_K, MAX_K);
  return { k: nk, x: px - ((px - v.x) * nk) / v.k, y: py - ((py - v.y) * nk) / v.k };
}

export function fitView(r: Rect | null, vw: number, vh: number, pad = 64, maxK = 1): View {
  if (!r || !vw || !vh) return { x: vw / 2, y: vh / 2, k: 1 };
  const k = clamp(Math.min((vw - pad * 2) / Math.max(r.w, 1), (vh - pad * 2) / Math.max(r.h, 1), maxK), MIN_K, MAX_K);
  return { k, x: vw / 2 - (r.x + r.w / 2) * k, y: vh / 2 - (r.y + r.h / 2) * k };
}

// ── edits (each returns a new document)

const set = (d: Doc, f: (e: El) => El): Doc => ({ ...d, els: d.els.map(f) });

export const add = (d: Doc, el: El): Doc => ({ ...d, els: [...d.els, el] });

export function update<T extends El>(d: Doc, id: string, patch: Partial<T>): Doc {
  return set(d, (e) => (e.id === id ? ({ ...e, ...patch } as El) : e));
}

/** Delete elements. Arrows that were glued to them stay, now free where they were. */
export function remove(d: Doc, ids: Iterable<string>): Doc {
  const gone = new Set(ids);
  const before = d;
  const freed = set(d, (e) => {
    if (e.t !== "arrow") return e;
    const free = (end: End): End => (end.to && gone.has(end.to) ? { x: endPoint(before, end).x, y: endPoint(before, end).y } : end);
    return { ...e, a: free(e.a), b: free(e.b) };
  });
  return { ...freed, els: freed.els.filter((e) => !gone.has(e.id)) };
}

/** Move elements. An arrow moved by itself comes unglued; one moved with its boxes stays glued. */
export function move(d: Doc, ids: Iterable<string>, dx: number, dy: number): Doc {
  const mv = new Set(ids);
  const shift = (end: End): End => {
    if (end.to && mv.has(end.to)) return end;
    const p = endPoint(d, end);
    return { x: p.x + dx, y: p.y + dy };
  };
  return set(d, (e) => {
    if (!mv.has(e.id)) return e;
    switch (e.t) {
      case "pen": return { ...e, pts: e.pts.map((n, i) => n + (i % 2 ? dy : dx)) };
      case "arrow": return { ...e, a: shift(e.a), b: shift(e.b) };
      default: return { ...e, x: e.x + dx, y: e.y + dy };
    }
  });
}

export function setEnd(d: Doc, id: string, which: "a" | "b", end: End): Doc {
  return set(d, (e) => (e.id === id && e.t === "arrow" ? { ...e, [which]: end } : e));
}

/** Copies with new ids; arrows between copied elements stay glued to the copies. */
export function duplicate(d: Doc, ids: Iterable<string>, newId: () => string, offset = GRID * 2): { doc: Doc; ids: string[] } {
  const src = new Set(ids);
  const map = new Map<string, string>();
  for (const e of d.els) if (src.has(e.id)) map.set(e.id, newId());
  const copies: El[] = [];
  for (const e of d.els) {
    if (!src.has(e.id)) continue;
    const id = map.get(e.id)!;
    if (e.t === "arrow") {
      const end = (n: End): End => (n.to && map.has(n.to) ? { ...n, to: map.get(n.to) } : { x: endPoint(d, n).x + offset, y: endPoint(d, n).y + offset });
      copies.push({ ...e, id, a: end(e.a), b: end(e.b) });
    } else if (e.t === "pen") copies.push({ ...e, id, pts: e.pts.map((n) => n + offset) });
    else copies.push({ ...e, id, x: e.x + offset, y: e.y + offset });
  }
  return { doc: { ...d, els: [...d.els, ...copies]}, ids: copies.map((c) => c.id) };
}

export function reorder(d: Doc, ids: Iterable<string>, to: "front" | "back"): Doc {
  const pick = new Set(ids);
  const a = d.els.filter((e) => pick.has(e.id));
  const rest = d.els.filter((e) => !pick.has(e.id));
  return { ...d, els: to === "front" ? [...rest, ...a] : [...a, ...rest] };
}

// ── groups, lock, style, align

/** The ids plus everything grouped with any of them. */
export function withGroups(d: Doc, ids: Iterable<string>): string[] {
  const want = new Set(ids);
  const groups = new Set(d.els.filter((e) => want.has(e.id) && e.group).map((e) => e.group));
  return d.els.filter((e) => want.has(e.id) || (e.group && groups.has(e.group))).map((e) => e.id);
}

/** Apply the same property changes to several elements (those the property makes sense for). */
export function restyle(d: Doc, ids: Iterable<string>, patch: Record<string, unknown>): Doc {
  const pick = new Set(ids);
  return set(d, (e) => {
    if (!pick.has(e.id)) return e;
    const next: Record<string, unknown> = { ...e };
    for (const [k, v] of Object.entries(patch)) {
      const ok =
        k === "locked" || k === "color" ? e.t !== "sticky" && e.t !== "image" && e.t !== "file" || k === "locked"
        : k === "fill" || k === "shape" || k === "style" ? e.t === "box"
        : k === "weight" ? e.t === "box" || e.t === "pen" || e.t === "arrow"
        : k === "dashed" || k === "head" || k === "straight" ? e.t === "arrow"
        : k === "size" || k === "bold" ? e.t === "text"
        : false;
      if (!ok) continue;
      if (v === undefined || v === false && (k === "locked" || k === "straight")) delete next[k];
      else next[k] = v;
    }
    return next as unknown as El;
  });
}

export function group(d: Doc, ids: Iterable<string>, gid: string): Doc {
  const pick = new Set(ids);
  return pick.size < 2 ? d : set(d, (e) => (pick.has(e.id) ? { ...e, group: gid } : e));
}
export function ungroup(d: Doc, ids: Iterable<string>): Doc {
  const pick = new Set(withGroups(d, ids));
  return set(d, (e) => {
    if (!pick.has(e.id) || !e.group) return e;
    const { group: _g, ...rest } = e;
    return rest as El;
  });
}

export type Align = "left" | "center" | "right" | "top" | "middle" | "bottom";
/** Line elements up along an edge or centre of their combined box. Arrows stay glued; free ones move too. */
export function align(d: Doc, ids: Iterable<string>, how: Align, measure?: Measure): Doc {
  const pick = [...ids];
  const all = contentBounds(d, pick, measure);
  if (!all || pick.length < 2) return d;
  let out = d;
  for (const id of pick) {
    const e = byId(d, id);
    if (!e || e.t === "arrow") continue;
    const r = boundsOf(d, e, measure);
    const dx = how === "left" ? all.x - r.x : how === "right" ? all.x + all.w - r.x - r.w : how === "center" ? all.x + all.w / 2 - r.x - r.w / 2 : 0;
    const dy = how === "top" ? all.y - r.y : how === "bottom" ? all.y + all.h - r.y - r.h : how === "middle" ? all.y + all.h / 2 - r.y - r.h / 2 : 0;
    if (dx || dy) out = move(out, [id], Math.round(dx), Math.round(dy));
  }
  return out;
}

/** Even gaps between elements along an axis (three or more). */
export function distribute(d: Doc, ids: Iterable<string>, axis: "x" | "y", measure?: Measure): Doc {
  const els = [...ids].map((id) => byId(d, id)).filter((e): e is El => !!e && e.t !== "arrow");
  if (els.length < 3) return d;
  const rs = els.map((e) => ({ e, r: boundsOf(d, e, measure) })).sort((a, b) => (axis === "x" ? a.r.x - b.r.x : a.r.y - b.r.y));
  const size = (r: Rect) => (axis === "x" ? r.w : r.h);
  const start = axis === "x" ? rs[0].r.x : rs[0].r.y;
  const end = axis === "x" ? rs.at(-1)!.r.x + rs.at(-1)!.r.w : rs.at(-1)!.r.y + rs.at(-1)!.r.h;
  const gap = (end - start - rs.reduce((n, { r }) => n + size(r), 0)) / (rs.length - 1);
  let at = start, out = d;
  for (const { e, r } of rs) {
    const delta = Math.round(at - (axis === "x" ? r.x : r.y));
    if (delta) out = move(out, [e.id], axis === "x" ? delta : 0, axis === "y" ? delta : 0);
    at += size(r) + gap;
  }
  return out;
}

// ── words, for search and the status bar

export function textOf(d: Doc): string {
  const out: string[] = [];
  for (const e of d.els) {
    if (e.t === "box") out.push(e.title, e.sub);
    else if (e.t === "sticky" || e.t === "text") out.push(e.text);
    else if (e.t === "arrow") out.push(e.label);
    else if (e.t === "file") out.push(e.name);
  }
  return out.filter(Boolean).join("\n");
}

// ── export

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Break text into lines no wider than `width`, the way the board wraps a note (words kept whole). */
export function wrap(text: string, width: number, size: number, measure: Measure = estimate): string {
  return text
    .split("\n")
    .map((line) => {
      const out: string[] = [];
      let cur = "";
      for (const word of line.split(" ")) {
        const next = cur ? `${cur} ${word}` : word;
        if (cur && measure(next, size, false).w > width) {
          out.push(cur);
          cur = word;
        } else cur = next;
      }
      out.push(cur);
      return out.join("\n");
    })
    .join("\n");
}

/** A standalone SVG of the drawing (black on white, whatever the theme). */
/** `images` turns an image record id into its data URL. */
export function toSvg(d: Doc, pad = 24, images: (blob: string) => string | undefined = () => undefined): string {
  const b = contentBounds(d) ?? { x: 0, y: 0, w: 100, h: 60 };
  const X = b.x - pad, Y = b.y - pad, W = b.w + pad * 2, H = b.h + pad * 2;
  const f = 'font-family="system-ui, sans-serif"';
  const parts: string[] = [];
  const lines = (txt: string, x: number, y: number, size: number, extra = "") =>
    txt.split("\n").map((l, i) => `<text x="${x}" y="${y + size * 1.3 * (i + 1)}" font-size="${size}" ${f} ${extra}>${esc(l)}</text>`).join("");
  for (const e of d.els) {
    if (e.t === "box") {
      const dark = e.style === "dark";
      const ink = e.color ?? "#000";
      const fill = e.fill ?? (dark ? ink : "#fff");
      const sw = e.weight ?? 2;
      const dash = e.style === "dashed" ? ' stroke-dasharray="6 5"' : "";
      const st = `stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"${dash}`;
      parts.push(
        e.shape === "ellipse" ? `<ellipse cx="${e.x + e.w / 2}" cy="${e.y + e.h / 2}" rx="${e.w / 2}" ry="${e.h / 2}" fill="${fill}" ${st}/>`
        : e.shape === "diamond" ? `<polygon points="${e.x + e.w / 2},${e.y} ${e.x + e.w},${e.y + e.h / 2} ${e.x + e.w / 2},${e.y + e.h} ${e.x},${e.y + e.h / 2}" fill="${fill}" ${st}/>`
        : `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="10" fill="${fill}" ${st}/>`,
      );
      const cx = e.shape ? e.x + e.w / 2 : e.x + 16, anchorAttr = e.shape ? ' text-anchor="middle"' : "";
      const ty = e.shape ? e.y + e.h / 2 - (e.sub ? 14 : 8) : e.y + 6;
      const textInk = e.fill ? "#1e1e1e" : dark ? "#fff" : "#000";
      const room = e.shape ? e.w * 0.62 : e.w - 32;
      const title = wrap(e.title, room, 16);
      const rows = title.split("\n").length;
      const top = e.shape ? e.y + e.h / 2 - (rows * 16 * 1.3) / 2 - (e.sub ? 10 : 4) : ty;
      parts.push(lines(title, cx, top, 16, `font-weight="600" fill="${textInk}"${anchorAttr}`));
      if (e.sub) parts.push(lines(wrap(e.sub, room, 12), cx, top + rows * 16 * 1.3 + 4, 12, `fill="${e.fill ? "#444" : dark ? "#ddd" : "#666"}"${anchorAttr}`));
    } else if (e.t === "sticky") {
      parts.push(`<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="6" fill="#ffec99" stroke="#00000022" stroke-width="1"/>`);
      parts.push(lines(wrap(e.text, e.w - 28, 15), e.x + 14, e.y + 6, 15, 'fill="#1e1e1e"'));
    } else if (e.t === "text") {
      parts.push(lines(e.text, e.x, e.y - 2, TEXT_SIZES[e.size - 1], `fill="${e.color ?? "#000"}"${e.bold ? ' font-weight="700"' : ""}`));
    } else if (e.t === "pen") {
      const p: Pt[] = [];
      for (let i = 0; i + 1 < e.pts.length; i += 2) p.push({ x: e.pts[i], y: e.pts[i + 1] });
      parts.push(`<path d="${smoothPath(p)}" fill="none" stroke="${e.color ?? "#000"}" stroke-width="${(e.weight ?? 2) * 1.25}" stroke-linejoin="round" stroke-linecap="round"/>`);
    } else if (e.t === "arrow") {
      const pts = arrowPath(d, e);
      const ink = e.color ?? "#000", w = e.weight ?? 2;
      parts.push(`<path d="${roundedPath(pts)}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${e.dashed ? ' stroke-dasharray="7 6"' : ""}/>`);
      if (e.head && pts.length > 1) parts.push(`<path d="${arrowHead(pts, w)}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`);
      if (e.label) {
        const m = labelPoint(pts);
        parts.push(`<text x="${m.x}" y="${m.y + 4}" font-size="12" text-anchor="middle" font-family="ui-monospace, monospace" fill="#000" paint-order="stroke" stroke="#fff" stroke-width="8">${esc(e.label)}</text>`);
      }
    } else if (e.t === "file") {
      parts.push(`<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="#fff" stroke="#000" stroke-width="1.5"/>`);
      parts.push(`<text x="${e.x + 14}" y="${e.y + e.h / 2 + 4}" font-size="13" font-family="ui-monospace, monospace" fill="#000">${esc(e.name.length > 30 ? e.name.slice(0, 29) + "…" : e.name)}</text>`);
    } else if (e.t === "image") {
      const src = images(e.blob);
      if (src && src.startsWith("data:image/")) parts.push(`<image x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" href="${esc(src)}"/>`);
      else parts.push(`<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="none" stroke="#000" stroke-dasharray="4 4"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${X} ${Y} ${W} ${H}" width="${W}" height="${H}"><rect x="${X}" y="${Y}" width="${W}" height="${H}" fill="#fff"/>${parts.join("")}</svg>`;
}
