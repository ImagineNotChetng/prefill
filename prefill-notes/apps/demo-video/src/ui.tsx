// Building blocks copied from the prefill Notes design (v1): colours, sidebar,
// header, notebook covers, buttons. Static markup only; motion lives in scenes.
import type { CSSProperties, ReactNode } from "react";

export const C = {
  paper: "#F7F6F2",
  ink: "#0B0B0B",
  side: "#EFEDE7",
  muted: "#5C5952",
  hair: "#D6D3CB",
  white: "#FFFFFF",
  sel: "#DEDBD3",
  faint: "#A9A59C",
};

export const SANS = "'Geist Variable', system-ui, sans-serif";
export const MONO = "'Geist Mono Variable', ui-monospace, monospace";

export const notch3 =
  "polygon(0 3px,3px 3px,3px 0,calc(100% - 3px) 0,calc(100% - 3px) 3px,100% 3px,100% calc(100% - 3px),calc(100% - 3px) calc(100% - 3px),calc(100% - 3px) 100%,3px 100%,3px calc(100% - 3px),0 calc(100% - 3px))";

export const DITHER: Record<string, CSSProperties> = {
  check: {
    backgroundImage: `conic-gradient(${C.ink} 25%,transparent 0 50%,${C.ink} 0 75%,transparent 0)`,
    backgroundSize: "4px 4px",
  },
  dots: { backgroundImage: `radial-gradient(${C.ink} 1.2px,transparent 1.5px)`, backgroundSize: "5px 5px" },
  diag: { backgroundImage: `repeating-linear-gradient(45deg,${C.ink} 0 2px,transparent 2px 6px)` },
  rows: { backgroundImage: `repeating-linear-gradient(0deg,${C.ink} 0 2px,transparent 2px 6px)` },
  big: {
    backgroundImage: `conic-gradient(${C.ink} 25%,transparent 0 50%,${C.ink} 0 75%,transparent 0)`,
    backgroundSize: "12px 12px",
  },
  fine: { backgroundImage: `radial-gradient(${C.ink} .8px,transparent 1px)`, backgroundSize: "3px 3px" },
};

export const BOOKS = [
  { name: "Research log", count: 38, tex: "check", when: "2m ago" },
  { name: "Rust learnings", count: 61, tex: "dots", when: "yesterday" },
  { name: "Product ideas", count: 27, tex: "diag", when: "Mon" },
  { name: "Reading notes", count: 44, tex: "rows", when: "Sun" },
  { name: "System design", count: 30, tex: "big", when: "Sun" },
  { name: "Recipes", count: 14, tex: "fine", when: "Nov 28" },
];

export const PAGES = [
  { t: "Postgres index notes", canvas: false },
  { t: "Sync architecture", canvas: true },
  { t: "k6 load test results", canvas: false },
];

export function Kbd({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <span
      style={{
        display: "inline-block",
        border: "1px solid currentColor",
        padding: "0 4px",
        font: `500 11px ${MONO}`,
        lineHeight: "16px",
        boxShadow: "0 1px 0 currentColor",
        ...style,
      }}
    >
      {children}
    </span>
  );
}

export function Btn({ children, primary }: { children: ReactNode; primary?: boolean }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        height: 36,
        padding: "0 14px",
        border: `1px solid ${C.ink}`,
        background: primary ? C.ink : C.paper,
        color: primary ? C.paper : C.ink,
        font: `500 13.5px ${SANS}`,
        clipPath: notch3,
      }}
    >
      {children}
    </span>
  );
}

function Icon({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges">
      <path d={d} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
const I = {
  shelf: "M0 1h2v6H0zM3 1h2v6H3zM6 2h2v5H6z",
  recent: "M2 0h4v1h1v1h1v4H7v1H6v1H2V7H1V6H0V2h1V1h1zM3 2v3h3V4H4V2z",
  tags: "M0 0h4l4 4-4 4-4-4zM2 2v1h1V2z",
  text: "M1 0h6v8H1zM2 2v1h4V2zM2 4v1h4V4z",
  canvas: "M0 0h8v8H0zM1 1v6h6V1zM2 4h1v1H2zM4 2h1v1H4zM5 5h1v1H5z",
  search: "M1 0h4v1h1v4H5v1H1V5H0V1h1zM1 1v4h4V1zM5 5h1v1h1v1h1v1H7V7H6V6H5z",
  open: "M1 2h6v1H6v1H5v1H4v1H3V5H2V4H1z",
  closed: "M2 1h1v1h1v1h1v1h1v1H5v1H4v1H3v1H2z",
};

export function Sidebar({ active }: { active: "shelf" | "postgres" | "sync" }) {
  const row = (on: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "7px 10px",
    background: on ? C.sel : "transparent",
    boxShadow: on ? `inset 3px 0 0 ${C.ink}` : "none",
    fontWeight: on ? 600 : 400,
  });
  return (
    <nav
      style={{
        width: 264,
        height: "100%",
        boxSizing: "border-box",
        background: C.side,
        borderRight: `1px solid ${C.hair}`,
        display: "flex",
        flexDirection: "column",
        fontSize: 14,
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 16px 12px" }}>
        <svg width={18} height={18} viewBox="0 0 8 8" shapeRendering="crispEdges">
          <path fill={C.ink} d="M1 1h4v1H1zM1 2h1v5H1zM5 2h1v2H5zM2 4h3v1H2zM6 6h1v1H6z" />
        </svg>
        <span style={{ fontWeight: 600, fontSize: 15 }}>prefill notes</span>
      </div>
      <div style={{ padding: "0 12px 10px" }}>
        <div
          style={{
            height: 36,
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "0 10px",
            border: `1px solid ${C.ink}`,
            background: C.paper,
            color: C.muted,
            fontSize: 13,
            clipPath: notch3,
          }}
        >
          <Icon d={I.search} />
          Search notes
          <Kbd style={{ marginLeft: "auto", color: C.ink }}>⌘K</Kbd>
        </div>
      </div>
      <div style={{ padding: "0 8px", display: "flex", flexDirection: "column", gap: 1 }}>
        <div style={row(active === "shelf")}>
          <Icon d={I.shelf} />
          Shelf
        </div>
        <div style={row(false)}>
          <Icon d={I.recent} />
          Recent
        </div>
        <div style={row(false)}>
          <Icon d={I.tags} />
          Tags
        </div>
      </div>
      <div style={{ padding: "18px 18px 6px", fontSize: 12, fontWeight: 600, color: C.muted }}>Notebooks</div>
      <div style={{ flex: 1, padding: "0 8px" }}>
        {BOOKS.map((b, i) => {
          const open = i === 0 && active !== "shelf";
          return (
            <div key={b.name}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px" }}>
                <span style={{ color: C.muted, display: "flex" }}>
                  <Icon d={open ? I.open : I.closed} size={10} />
                </span>
                <span style={{ width: 14, height: 18, border: `1px solid ${C.ink}`, background: C.paper, ...DITHER[b.tex] }} />
                <span style={{ flex: 1, fontWeight: 500 }}>{b.name}</span>
                <span style={{ fontFamily: MONO, fontSize: 11, color: C.muted }}>{b.count}</span>
              </div>
              {open && (
                <div style={{ marginLeft: 17, borderLeft: `1px dashed ${C.faint}`, padding: "2px 0 6px" }}>
                  {PAGES.map((p) => {
                    const on = (active === "postgres" && !p.canvas && p.t.startsWith("Postgres")) || (active === "sync" && p.canvas);
                    return (
                      <div key={p.t} style={{ ...row(on), padding: "6px 10px 6px 12px", gap: 8, fontSize: 13.5 }}>
                        <Icon d={p.canvas ? I.canvas : I.text} size={12} />
                        {p.t}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ borderTop: `1px solid ${C.hair}`, padding: "12px 18px", display: "flex", alignItems: "center", gap: 8, fontFamily: MONO, fontSize: 11.5, color: C.muted }}>
        <span style={{ width: 7, height: 7, background: C.ink }} />
        Synced · end-to-end encrypted
      </div>
    </nav>
  );
}

export function TopBar({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <header
      style={{
        height: 52,
        flexShrink: 0,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "0 20px 0 28px",
        borderBottom: `1px solid ${C.hair}`,
        fontSize: 14,
      }}
    >
      {children}
      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>{right}</div>
    </header>
  );
}

export function Crumb({ book, page }: { book: string; page: string }) {
  return (
    <span style={{ display: "flex", gap: 8 }}>
      <span style={{ color: C.muted }}>{book}</span>
      <span style={{ color: C.faint }}>/</span>
      <span style={{ fontWeight: 600 }}>{page}</span>
    </span>
  );
}

export function SaveState({ label }: { label: string }) {
  return (
    <span style={{ fontFamily: MONO, fontSize: 12, color: C.muted, display: "flex", alignItems: "center", gap: 6, marginRight: 6 }}>
      <span style={{ width: 7, height: 7, background: C.ink }} />
      {label}
    </span>
  );
}

export function TypeSwitch({ canvas }: { canvas: boolean }) {
  const cell = (on: boolean): CSSProperties => ({
    padding: "6px 12px",
    fontWeight: 500,
    background: on ? C.ink : "transparent",
    color: on ? C.paper : C.ink,
  });
  return (
    <span style={{ display: "flex", border: `1px solid ${C.ink}`, fontSize: 13 }}>
      <span style={cell(!canvas)}>Text</span>
      <span style={cell(canvas)}>Canvas</span>
    </span>
  );
}
