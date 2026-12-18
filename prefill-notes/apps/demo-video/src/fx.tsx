import { useLayoutEffect, useRef } from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { C } from "./ui";

export const ease = Easing.bezier(0.16, 1, 0.3, 1);

/** interpolate with clamping and the house easing. */
export function tween(frame: number, input: [number, number], output: [number, number], easing = ease) {
  return interpolate(frame, input, output, {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing,
  });
}

/** Quantise 0..1 into n steps, for the pixel UI's stepped motion. */
export const steps = (v: number, n: number) => Math.round(v * n) / n;

/** Characters of `text` visible after typing from `start` at `cps` chars/sec (30 fps). */
export function typed(text: string, frame: number, start: number, cps = 28) {
  const n = Math.max(0, Math.floor(((frame - start) / 30) * cps));
  return text.slice(0, n);
}

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * 1-bit noise that covers the area as `progress` goes 0→1, sweeping down.
 * Deterministic per frame so renders are repeatable.
 */
export function Noise({
  progress,
  width,
  height,
  cell = 8,
  seed = 1,
}: {
  progress: number;
  width: number;
  height: number;
  cell?: number;
  seed?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const frame = useCurrentFrame();
  const flicker = Math.floor(frame / 2);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, width, height);
    if (progress <= 0) return;
    const cols = Math.ceil(width / cell);
    const rows = Math.ceil(height / cell);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const t = 0.55 * hash(x + seed * 7919, y) + 0.45 * (y / rows);
        if (t >= progress * 1.001) continue;
        ctx.fillStyle = hash(x * 31 + flicker, y * 17 + seed) < 0.46 ? C.ink : C.paper;
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
  }, [progress, width, height, cell, seed, flicker]);
  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      style={{ position: "absolute", inset: 0, width, height, pointerEvents: "none" }}
    />
  );
}

/** System-style arrow cursor following keyframes [frame, x, y]. A click shows a small ring. */
export function Cursor({ path, clicks = [] }: { path: [number, number, number][]; clicks?: number[] }) {
  const frame = useCurrentFrame();
  let x = path[0][1];
  let y = path[0][2];
  for (let i = 1; i < path.length; i++) {
    const [f0, x0, y0] = path[i - 1];
    const [f1, x1, y1] = path[i];
    if (frame >= f0) {
      x = tween(frame, [f0, f1], [x0, x1], Easing.bezier(0.65, 0, 0.35, 1));
      y = tween(frame, [f0, f1], [y0, y1], Easing.bezier(0.65, 0, 0.35, 1));
    }
  }
  const pressed = clicks.some((c) => frame >= c && frame < c + 5);
  const last = [...clicks].reverse().find((c) => frame >= c && frame < c + 12);
  const ring = last === undefined ? 0 : (frame - last) / 12;
  return (
    <>
      {last !== undefined && (
        <div
          style={{
            position: "absolute",
            left: x - 14 - ring * 10,
            top: y - 14 - ring * 10,
            width: 28 + ring * 20,
            height: 28 + ring * 20,
            borderRadius: "50%",
            border: `2px solid ${C.ink}`,
            opacity: 0.5 * (1 - ring),
            zIndex: 49,
          }}
        />
      )}
      <svg
        width={24}
        height={30}
        viewBox="0 0 20 25"
        style={{
          position: "absolute",
          left: x - 2,
          top: y - 1,
          scale: pressed ? 0.9 : 1,
          transformOrigin: "2px 1px",
          zIndex: 50,
          filter: "drop-shadow(0 2px 3px rgba(0,0,0,.25))",
        }}
      >
        <path
          d="M2 1.5v18.6l4.6-4.4 3.1 7.1 3.3-1.4-3.1-7h6.4z"
          fill={C.ink}
          stroke="#FFFFFF"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      </svg>
    </>
  );
}
