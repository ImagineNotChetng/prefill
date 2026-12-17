import { useEffect, useRef, useState, type ReactNode } from "react";
import { switchApp } from "./handoff";

const APPS = [
  { id: "notes", name: "Notes" },
  { id: "journal", name: "Journal" },
  { id: "tasks", name: "Tasks" },
  { id: "drive", name: "Drive" },
  { id: "docs", name: "Docs" },
  { id: "sheets", name: "Sheets" },
] as const;

type AppId = (typeof APPS)[number]["id"];
const NAME = Object.fromEntries(APPS.map((a) => [a.id, a.name])) as Record<AppId, string>;

function Caret({ open }: { open: boolean }) {
  return (
    <svg width="9" height="6" viewBox="0 0 9 6" aria-hidden="true" shapeRendering="crispEdges" className={`flex-none transition-transform duration-100 ${open ? "rotate-180" : ""}`}>
      <path d="M0 1h1v1h1v1h1v1h3V3h1V2h1V1H7v1H6v1H3V2H2V1z" fill="currentColor" />
    </svg>
  );
}

/** A small pixel glyph for each app. */
export function AppGlyph({ id, size = 16 }: { id: AppId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" shapeRendering="crispEdges" fill="none" stroke="currentColor" strokeWidth="2" className="flex-none">
      {id === "drive" && <path d="M2 7V3h5l2 2h5v8H2V7h12" />}
      {id === "docs" && <path d="M3 2h7l3 3v9H3zM6 7h4M6 10h4" />}
      {id === "sheets" && <path d="M2 2h12v12H2zM2 6h12M2 10h12M7 6v8" />}
      {id === "notes" && (
        <>
          <rect x="3" y="2" width="10" height="12" />
          <path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3" />
        </>
      )}
      {id === "journal" && (
        <>
          <rect x="2.5" y="2" width="11" height="12" />
          <path d="M5.5 2v12M7.5 5h4M7.5 8h4" />
        </>
      )}
      {id === "tasks" && (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" />
          <path d="M4.75 8l2.25 2.25L10.75 5.75" />
        </>
      )}
    </svg>
  );
}

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" shapeRendering="crispEdges" className="ml-auto flex-none">
      <path d="M1 6h2v2h1v1h2V8h1V6h1V4h1V2H7v2H6v2H5v1H4V6H3V5H2v1z" fill="currentColor" />
    </svg>
  );
}

/**
 * The app selector in every prefill header: the app you are in, with a chevron and the word
 * "Switch app" for assistive tech. Clicking it opens Notes, Journal and Tasks; links stay on
 * this origin (/notes/, /journal/, /tasks/) and hand the unlocked key over in this tab, so
 * switching apps does not ask for the password again.
 */
export function AppMenu({ current, children,beforeSwitch }: { beforeSwitch?:()=>Promise<void>; current: AppId; /** Extra brand content shown inside the trigger (unused by the default label). */ children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // Start keyboard users on the first app they can switch to.
    menu.current?.querySelector<HTMLElement>("a[role=menuitem]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    addEventListener("pointerdown", onDown);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("pointerdown", onDown);
      removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("a[role=menuitem]") ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? (at + 1 + items.length) % items.length : (at - 1 + items.length) % items.length;
    items[next].focus();
  };

  return (
    <div ref={wrap} className="relative flex-none">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Switch app"
        onClick={() => setOpen((v) => !v)}
        className={`-ml-1 flex h-8 items-center gap-1.5 px-1.5 text-[14px] font-semibold tracking-tight pointer-coarse:h-10 ${open ? "bg-ink text-paper" : "hover:bg-hair/60"}`}
      >
        {children}
        {NAME[current]}
        <Caret open={open} />
        <span className="sr-only">Switch app</span>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="Switch app"
          onKeyDown={onMenuKey}
          className="absolute left-0 top-full z-50 mt-2 w-52 border border-ink bg-paper p-1.5 text-ink shadow-[3px_3px_0_var(--color-ink)]"
        >
          <a
            role="menuitem"
            href="/drive/?home=1"
            onClick={(e) => void switchApp(e, "drive", beforeSwitch)}
            className="flex h-9 items-center gap-2.5 px-2 text-[13.5px] hover:bg-side focus-visible:bg-side focus-visible:outline-none pointer-coarse:h-10"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" shapeRendering="crispEdges" fill="none" stroke="currentColor" strokeWidth="2" className="flex-none">
              <path d="M2 8l6-5 6 5M4 8v5h8V8M7 13v-3h2v3" />
            </svg>
            Home
            <span className="ml-auto font-mono text-[10px] text-muted">dashboard</span>
          </a>
          <div className="mx-1 my-1 h-px bg-hair" />
          <p className="px-2 pb-1 pt-1 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">prefill apps</p>
          {APPS.map((app) =>
            app.id === current ? (
              <span key={app.id} role="menuitem" aria-current="page" aria-disabled="true" className="flex h-9 items-center gap-2.5 bg-side px-2 text-[13.5px] font-medium pointer-coarse:h-10">
                <AppGlyph id={app.id} />
                {app.name}
                <Check />
              </span>
            ) : (
              <a
                key={app.id}
                role="menuitem"
                href={`/${app.id}/`}
                onClick={(e) => void switchApp(e, app.id,beforeSwitch)}
                className="flex h-9 items-center gap-2.5 px-2 text-[13.5px] hover:bg-side focus-visible:bg-side focus-visible:outline-none pointer-coarse:h-10"
              >
                <AppGlyph id={app.id} />
                {app.name}
              </a>
            ),
          )}
        </div>
      )}
    </div>
  );
}
