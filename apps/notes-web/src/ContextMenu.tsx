import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./icons";

export type MenuItem =
  | "sep"
  | { label: string; icon?: IconName; hint?: string; checked?: boolean; disabled?: boolean; onSelect: () => void };

type Open = { x: number; y: number; items: MenuItem[] };

/**
 * Right-click and button menus. `show` is for a contextmenu event, `at` for a fixed point (a
 * button). Render `menu` once somewhere in the tree.
 */
export function useContextMenu() {
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const show = useCallback(
    (e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, items: MenuItem[]) => {
      e.preventDefault();
      e.stopPropagation();
      setOpen({ x: e.clientX, y: e.clientY, items });
    },
    [],
  );
  const at = useCallback((x: number, y: number, items: MenuItem[]) => setOpen({ x, y, items }), []);
  const menu: ReactNode = open ? <Menu {...open} onClose={close} /> : null;
  return { show, at, close, menu };
}

function Menu({ x, y, items, onClose }: Open & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // keep the whole menu on screen
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(4, Math.min(x, innerWidth - width - 8)),
      top: Math.max(4, Math.min(y, innerHeight - height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      const buttons = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      const go = (n: number) => {
        e.preventDefault();
        buttons[(n + buttons.length) % buttons.length]?.focus();
      };
      if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(-1);
      else if (e.key === "Tab") onClose();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    addEventListener("blur", onClose);
    addEventListener("resize", onClose);
    const scroll = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
      removeEventListener("blur", onClose);
      removeEventListener("resize", onClose);
      removeEventListener("scroll", scroll, true);
      // give focus back, unless the chosen action already moved it (a new name box, a dialog)
      if (!document.activeElement || document.activeElement === document.body) before?.focus?.();
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} role="menu" style={{ left: pos.left, top: pos.top, filter: "drop-shadow(3px 3px 0 var(--color-ink))" }} className="enter fixed z-50 min-w-[190px] max-w-[calc(100vw-12px)]" onContextMenu={(e) => e.preventDefault()}>
      <div className="notch-sm bg-ink p-[1px]">
        <div className="notch-sm max-h-[min(70dvh,560px)] overflow-y-auto bg-paper py-1">
          {items.map((item, i) =>
            item === "sep" ? (
              <div key={i} role="separator" className="my-1 h-px bg-hair" />
            ) : (
              <button
                key={i}
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  onClose();
                  item.onSelect();
                }}
                className="flex h-8 w-full items-center gap-3 px-3 text-left text-[13px] pointer-coarse:h-11 pointer-coarse:text-[15px] outline-none hover:bg-ink hover:text-paper focus:bg-ink focus:text-paper disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink"
              >
                {item.icon ? <Icon name={item.icon} /> : <span className="w-4 shrink-0" />}
                <span className="flex-1 truncate">{item.label}</span>
                {item.checked && <Icon name="check" />}
                {item.hint && <span aria-hidden className="font-mono text-[11px] opacity-60">{item.hint}</span>}
              </button>
            ),
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
