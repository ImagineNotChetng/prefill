import { useMemo, type CSSProperties } from "react";

type Particle = {
  id: number;
  dx: number;
  dy: number;
  size: number;
  color: string;
  rotate: number;
  delay: number;
  duration: number;
  shape: "square" | "plus" | "bar";
};

const COLORS = ["var(--color-ink)", "var(--color-live)", "#d98b2b", "#c95d43", "#4c78a8"];

/** Deterministic burst pattern: varied directions and colors, but identical every run. */
function makeParticles(seed: number, count = 30): Particle[] {
  let s = (seed * 9301 + 49297) >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return Array.from({ length: count }, (_, i) => {
    const angle = (Math.PI * 2 * i) / count + (rand() - 0.5) * 0.55;
    const distance = 32 + rand() * 52;
    const colors = COLORS;
    return {
      id: i,
      dx: Math.round(Math.cos(angle) * distance),
      dy: Math.round(Math.sin(angle) * distance) - 6,
      size: rand() > 0.78 ? 8 : 5 + Math.round(rand() * 3),
      color: colors[i % colors.length],
      rotate: Math.round((rand() - 0.5) * 280),
      delay: Math.round(rand() * 110),
      duration: 780 + Math.round(rand() * 340),
      shape: i % 5 === 0 ? "plus" : i % 4 === 0 ? "bar" : "square",
    };
  });
}

/**
 * Pixel confetti and a quick ring around the checkbox when a task is completed.
 * Mount it only when the task was just ticked; the animations run once.
 */
export function CompletionBurst({ variant = "row" }: { variant?: "row" | "card" | "detail" }) {
  const particles = useMemo(() => makeParticles(variant === "card" ? 2 : variant === "detail" ? 3 : 1, variant === "detail" ? 34 : 30), [variant]);
  return (
    <span className={`task-burst task-burst--${variant}`} aria-hidden="true">
      <span className="burst-ring" />
      {particles.map((p) => (
        <i
          key={p.id}
          className={`burst-particle burst-particle--${p.shape}`}
          style={
            {
              "--dx": `${p.dx}px`,
              "--dy": `${p.dy}px`,
              "--rot": `${p.rotate}deg`,
              "--delay": `${p.delay}ms`,
              "--duration": `${p.duration}ms`,
              width: p.size,
              height: p.size,
              background: p.color,
              "--particle-color": p.color,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}
