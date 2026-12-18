import { useCallback, useEffect, useRef, useState } from "react";

const CELL = 5; // css px per noise pixel
const STEPS = 7;
const STEP_MS = 40;
const INK = "#0b0b0b";
const PAPER = "#f7f6f2";

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The signature effect: the page dithers into 1-bit noise when you switch to
 * the server's view, and resolves back when you switch to yours.
 */
export function EncryptDemo() {
  const [view, setView] = useState<"you" | "server">("you");
  const [touched, setTouched] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const progress = useRef(0);
  const thresholds = useRef<Float32Array>(new Float32Array());
  const grid = useRef({ cols: 0, rows: 0 });
  const anim = useRef<number | null>(null);

  const draw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const { cols, rows } = grid.current;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    const p = progress.current;
    if (p <= 0) return;
    const t = thresholds.current;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (t[y * cols + x] >= p) continue;
        ctx.fillStyle = Math.random() < 0.46 ? INK : PAPER;
        ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      }
    }
  }, []);

  // Size the canvas to the page and build a threshold field: random per cell,
  // biased top-to-bottom so the noise sweeps down like a scan.
  useEffect(() => {
    const el = wrap.current;
    const c = canvas.current;
    if (!el || !c) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.ceil(w * dpr);
      c.height = Math.ceil(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      const cols = Math.ceil(w / CELL);
      const rows = Math.ceil(h / CELL);
      grid.current = { cols, rows };
      const t = new Float32Array(cols * rows);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) t[y * cols + x] = 0.55 * Math.random() + 0.45 * (y / rows) - 0.001;
      thresholds.current = t;
      draw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  // Stepped animation toward the target view.
  useEffect(() => {
    const target = view === "server" ? 1 : 0;
    if (anim.current) window.clearInterval(anim.current);
    if (reducedMotion()) {
      progress.current = target;
      draw();
      return;
    }
    const start = progress.current;
    let step = 0;
    anim.current = window.setInterval(() => {
      step++;
      progress.current = start + ((target - start) * step) / STEPS;
      draw();
      if (step >= STEPS) {
        window.clearInterval(anim.current!);
        anim.current = null;
      }
    }, STEP_MS);
    return () => {
      if (anim.current) window.clearInterval(anim.current);
    };
  }, [view, draw]);

  // Auto-play until the visitor takes over.
  useEffect(() => {
    if (touched || reducedMotion()) return;
    const id = window.setInterval(() => setView((v) => (v === "you" ? "server" : "you")), 3200);
    return () => window.clearInterval(id);
  }, [touched]);

  const pick = (v: "you" | "server") => {
    setTouched(true);
    setView(v);
  };

  return (
    <figure className="hard-shadow w-full">
      <div className="notch bg-ink p-[1px]">
        <div className="notch bg-paper">
          {/* window chrome */}
          <div className="flex items-center justify-between gap-3 border-b border-hair bg-side px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
              <span className="truncate">Travel</span>
              <span aria-hidden>/</span>
              <span className="truncate text-ink">Lisbon, March</span>
            </div>
            <div role="tablist" aria-label="Whose view" className="notch-sm flex shrink-0 bg-hair p-[1px]">
              {(["you", "server"] as const).map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => pick(v)}
                  className={`notch-sm px-2.5 py-1 text-[12px] transition-colors duration-100 ${
                    view === v ? "bg-ink text-paper" : "bg-side text-muted hover:text-ink"
                  }`}
                >
                  {v === "you" ? "You" : "Server"}
                </button>
              ))}
            </div>
          </div>

          {/* the page */}
          <div ref={wrap} className="relative">
            <article
              className="px-6 pt-6 pb-7 sm:px-8"
              aria-hidden={view === "server"}
            >
              <h3 className="text-[22px] font-semibold tracking-tight">Lisbon, March</h3>
              <p className="mt-1 text-[12px] text-muted">#travel</p>
              <div className="mt-5 space-y-3 text-[15px] leading-[1.65]">
                <p>
                  Landing 10:40 on the 14th. Marta says skip the tram 28 queue and walk up to Graça instead.
                </p>
                <ul className="space-y-1.5 pl-1">
                  {[
                    ["done", "Renew passport"],
                    ["done", "Book the flat in Alfama"],
                    ["todo", "Ask Marta about the bakery near Rossio"],
                  ].map(([s, t]) => (
                    <li key={t} className="flex items-start gap-2.5">
                      <span
                        aria-hidden
                        className={`mt-[7px] inline-block size-[10px] shrink-0 border border-ink ${s === "done" ? "bg-ink" : ""}`}
                      />
                      <span className={s === "done" ? "text-muted line-through decoration-ink" : ""}>{t}</span>
                    </li>
                  ))}
                </ul>
                <div className="notch-sm mt-2 flex items-center gap-3 bg-side p-3">
                  <div className="dither-25 size-12 shrink-0 border border-ink" aria-hidden />
                  <p className="text-[13px] leading-5 text-muted">flat-floorplan.jpg</p>
                </div>
              </div>
            </article>
            <canvas ref={canvas} className="pointer-events-none absolute inset-0" aria-hidden />
          </div>

          <figcaption className="border-t border-hair px-4 py-2 text-[12px] text-muted">
            {view === "you" ? "What you see." : "What our server stores."}
          </figcaption>
        </div>
      </div>
    </figure>
  );
}
