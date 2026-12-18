import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

/**
 * A drag handle between two panes. `vertical` is a vertical line that moves left and right.
 * The parent reads the position and applies it; this only reports how far the pointer moved
 * since the drag began. Arrow keys nudge it, a double-click resets it.
 */
export function Sash({
  vertical,
  label,
  value,
  onStart,
  onMove,
  onEnd,
  onNudge,
  onReset,
}: {
  vertical: boolean;
  label: string;
  /** 0-100, for assistive tech */
  value?: number;
  onStart: () => void;
  onMove: (delta: number) => void;
  onEnd: () => void;
  onNudge: (delta: number) => void;
  onReset: () => void;
}) {
  const from = useRef<number | null>(null);
  const [active, setActive] = useState(false);
  const cls = `resizing-${vertical ? "vertical" : "horizontal"}`;

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = vertical ? e.clientX : e.clientY;
    document.documentElement.classList.add(cls);
    setActive(true);
    onStart();
  };
  const move = (e: PointerEvent) => {
    if (from.current !== null) onMove((vertical ? e.clientX : e.clientY) - from.current);
  };
  const up = () => {
    if (from.current === null) return;
    from.current = null;
    document.documentElement.classList.remove(cls);
    setActive(false);
    onEnd();
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 12;
    const back = vertical ? "ArrowLeft" : "ArrowUp";
    const fwd = vertical ? "ArrowRight" : "ArrowDown";
    if (e.key === back || e.key === fwd) {
      e.preventDefault();
      onNudge(e.key === back ? -step : step);
    } else if (e.key === "Enter" || e.key === "Home") {
      e.preventDefault();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={value === undefined ? undefined : Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onDoubleClick={onReset}
      onKeyDown={key}
      className={`group relative z-20 shrink-0 touch-none outline-none ${vertical ? "h-full w-px cursor-col-resize" : "h-px w-full cursor-row-resize"} bg-hair`}
    >
      {/* the grab area is wider than the line */}
      <span aria-hidden className={`absolute ${vertical ? "inset-y-0 -left-[4px] w-[9px]" : "inset-x-0 -top-[4px] h-[9px]"}`} />
      <span
        aria-hidden
        className={`pointer-events-none absolute bg-ink opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 ${active ? "opacity-100" : ""} ${vertical ? "inset-y-0 -left-px w-[3px]" : "inset-x-0 -top-px h-[3px]"}`}
      />
    </div>
  );
}
