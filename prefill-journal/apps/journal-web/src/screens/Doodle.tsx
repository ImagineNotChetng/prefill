import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { GRID, LINE, snap, touches, strokePath } from "../journal/media";
import type { Stroke } from "../journal/types";

import {inks} from "../journal/media";
export type DrawTool = "doodle" | "eraser";

/**
 * Pencil drawing on a page. With the doodle tool, the mouse, a pen tablet or a finger draws;
 * with the eraser, strokes that are touched go. A stylus draws even while typing (`penAlways`),
 * and a finger then still scrolls the page. Read-only pages only show what was drawn.
 */
export function DoodleLayer({
  strokes,
  size = LINE,
  ink,
  tool,
  editable,
  penAlways,
  onChange,
}: {
  strokes: Stroke[];
  size?: number;
  ink?: Stroke["ink"];
  tool: DrawTool | null;
  editable: boolean;
  /** Draw with a stylus whatever tool is picked. */
  penAlways: boolean;
  onChange: (strokes: Stroke[]) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(560);
  const [live, setLive] = useState<Stroke[] | null>(null);
  const drawing = useRef<{ mode: DrawTool; id: number } | null>(null);

  useLayoutEffect(() => {
    const el = svg.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth || 560);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A stylus touching down anywhere on the page draws, even over the text being written.
  const penStart = useRef<(e: globalThis.PointerEvent) => void>(() => {});
  useEffect(() => {
    const el = svg.current?.parentElement;
    if (!el || !editable || !penAlways) return;
    const on = (e: globalThis.PointerEvent) => penStart.current(e);
    el.addEventListener("pointerdown", on, true);
    return () => el.removeEventListener("pointerdown", on, true);
  }, [editable, penAlways]);

  const shown = live ?? strokes;
  const at = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const begin = (e: { clientX: number; clientY: number; pointerId: number }, mode: DrawTool) => {
    drawing.current = { mode, id: e.pointerId };
    svg.current?.setPointerCapture(e.pointerId);
    const p = at(e);
    if (mode === "doodle") setLive([...strokes, { w: size, ink, pts: [round(snap(p.x) / width), snap(p.y)] }]);
    else setLive(strokes.filter((s) => !touches(s, width, p.x, p.y)));
  };
  penStart.current = (e) => {
    if (e.pointerType !== "pen" || tool || drawing.current) return;
    if ((e.target as Element).closest("[data-print], [data-print-bar], button, a, input")) return;
    e.preventDefault();
    e.stopPropagation();
    begin(e, "doodle");
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (!tool || e.button > 0) return;
    e.preventDefault();
    begin(e, tool);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const d = drawing.current;
    if (!d || d.id !== e.pointerId || !live) return;
    const p = at(e);
    if (d.mode === "eraser") {
      const keep = live.filter((s) => !touches(s, width, p.x, p.y));
      if (keep.length !== live.length) setLive(keep);
      return;
    }
    const last = live[live.length - 1];
    const x = round(snap(p.x) / width);
    const y = snap(p.y);
    const n = last.pts.length;
    if (Math.abs(last.pts[n - 2] * width - snap(p.x)) < GRID && Math.abs(last.pts[n - 1] - y) < GRID) return;
    setLive([...live.slice(0, -1), { ...last, pts: [...last.pts, x, y] }]);
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = null;
    if (live && live !== strokes) onChange(live);
    setLive(null);
  };

  return (
    <svg
      ref={svg}
      aria-hidden={!shown.length}
      role={shown.length ? "img" : undefined}
      aria-label={shown.length ? "A doodle" : undefined}
      className={`absolute inset-x-12 top-0 h-full w-[calc(100%-96px)] max-sm:inset-x-[22px] max-sm:w-[calc(100%-44px)] ${
        editable && tool ? `z-10 touch-none ${tool === "eraser" ? "cursor-cell" : "cursor-crosshair"}` : "pointer-events-none"
      }`}
      shapeRendering="crispEdges"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {shown.map((s, i) => (
        <path
          key={i}
          d={strokePath(s, width)}
          fill="none"
          stroke={s.ink ? inks[s.ink] : "var(--color-ink)"}
          strokeWidth={s.w}
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      ))}
    </svg>
  );
}

const round = (n: number) => Math.round(n * 10000) / 10000;
