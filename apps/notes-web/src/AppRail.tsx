import type { CSSProperties, MouseEvent } from "react";
import { switchApp } from "./handoff";
import { modKey } from "./platform";

export type AppId = "notes" | "journal" | "tasks" | "drive" | "docs" | "sheets";
export type RailId = "home" | AppId;

/** The six apps and their accents, shared by the rail and the dashboards. */
export const RAIL_APPS: { id: AppId; name: string; accent: string }[] = [
  { id: "notes", name: "Notes", accent: "#E6BE58" },
  { id: "journal", name: "Journal", accent: "#E89570" },
  { id: "tasks", name: "Tasks", accent: "#69BE89" },
  { id: "drive", name: "Drive", accent: "#72A8E8" },
  { id: "docs", name: "Docs", accent: "#A48BEA" },
  { id: "sheets", name: "Sheets", accent: "#4DC5B1" },
];

/** The permanent, icon-only app rail at the left edge (the same place in every product). */
export function AppRail({
  current,
  beforeSwitch,
  onSearch,
  onSettings,
  onAccount,
  accountInitial,
  accountLabel,
}: {
  current: RailId;
  /** Flush unsaved work before the key is handed to the next app. */
  beforeSwitch?: () => Promise<void>;
  onSearch?: () => void;
  onSettings?: () => void;
  onAccount?: () => void;
  accountInitial?: string;
  accountLabel?: string;
}) {
  const go = (e: MouseEvent<HTMLAnchorElement>, target: AppId) => {
    void switchApp(e, target, beforeSwitch);
  };

  return (
    <aside className="app-rail" aria-label="Prefill apps">
      <nav className="app-rail-group" aria-label="Workspace">
        <a
          href="/drive/?home=1"
          aria-label="Prefill Home"
          aria-current={current === "home" ? "page" : undefined}
          data-tip="Home"
          onClick={(e) => (current === "home" ? e.preventDefault() : go(e, "drive"))}
          className={`app-rail-item app-rail-home${current === "home" ? " is-active" : ""}`}
        >
          <RailGlyph id="home" />
        </a>
        <span className="app-rail-rule" aria-hidden />
        {RAIL_APPS.map((a) => {
          const active = current === a.id;
          return (
            <a
              key={a.id}
              href={`/${a.id}/`}
              aria-label={a.name}
              aria-current={active ? "page" : undefined}
              data-tip={a.name}
              style={{ "--rail-accent": a.accent } as CSSProperties}
              onClick={(e) => (active ? e.preventDefault() : go(e, a.id))}
              className={`app-rail-item${active ? " is-active" : ""}`}
            >
              <RailGlyph id={a.id} />
            </a>
          );
        })}
      </nav>

      <span className="app-rail-fill" />

      {(onSearch || onSettings || onAccount) && (
        <div className="app-rail-utils" role="group" aria-label="Tools">
          {onSearch && (
            <button type="button" className="app-rail-item app-rail-util" aria-label="Search" data-tip={`Search · ${modKey} K`} onClick={onSearch}>
              <RailGlyph id="search" />
            </button>
          )}
          {onSettings && (
            <button type="button" className="app-rail-item app-rail-util" aria-label="Settings" data-tip="Settings" onClick={onSettings}>
              <RailGlyph id="settings" />
            </button>
          )}
          {onAccount && (
            <button
              type="button"
              className="app-rail-item app-rail-util app-rail-avatar"
              aria-label={accountLabel ? `Account · ${accountLabel}` : "Account & security"}
              data-tip={accountLabel ? `${accountLabel} · account & security` : "Account & security"}
              onClick={onAccount}
            >
              <span aria-hidden="true">{(accountInitial || "P").slice(0, 1).toUpperCase()}</span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
}

const RAIL_PATHS: Record<RailId | "settings" | "search", string> = {
  home: "M10 3h4v1H10zM9 4h2v1H9zM13 4h2v1H13zM8 5h2v1H8zM14 5h2v1H14zM7 6h2v1H7zM15 6h2v1H15zM6 7h2v1H6zM16 7h2v1H16zM5 8h2v1H5zM17 8h2v1H17zM4 9h2v1H4zM18 9h2v1H18zM3 10h18v1H3zM3 11h18v1H3zM3 12h2v1H3zM19 12h2v1H19zM3 13h2v1H3zM19 13h2v1H19zM3 14h2v1H3zM10 14h4v1H10zM19 14h2v1H19zM3 15h2v1H3zM10 15h4v1H10zM19 15h2v1H19zM3 16h2v1H3zM10 16h4v1H10zM19 16h2v1H19zM3 17h2v1H3zM10 17h4v1H10zM19 17h2v1H19zM3 18h2v1H3zM10 18h4v1H10zM19 18h2v1H19zM3 19h18v1H3z",
  notes: "M5 3h14v1H5zM4 4h16v1H4zM4 5h2v1H4zM18 5h2v1H18zM1 6h7v1H1zM18 6h2v1H18zM1 7h7v1H1zM9 7h8v1H9zM18 7h2v1H18zM4 8h2v1H4zM9 8h8v1H9zM18 8h2v1H18zM4 9h2v1H4zM18 9h2v1H18zM4 10h2v1H4zM18 10h2v1H18zM1 11h7v1H1zM9 11h8v1H9zM18 11h2v1H18zM1 12h7v1H1zM9 12h8v1H9zM18 12h2v1H18zM4 13h2v1H4zM18 13h2v1H18zM4 14h2v1H4zM18 14h2v1H18zM4 15h2v1H4zM9 15h5v1H9zM18 15h2v1H18zM1 16h7v1H1zM9 16h5v1H9zM18 16h2v1H18zM1 17h7v1H1zM18 17h2v1H18zM4 18h2v1H4zM18 18h2v1H18zM4 19h16v1H4zM5 20h14v1H5z",
  journal: "M4 2h16v1H4zM3 3h18v1H3zM3 4h2v1H3zM7 4h2v1H7zM11 4h6v1H11zM19 4h2v1H19zM3 5h2v1H3zM7 5h2v1H7zM11 5h6v1H11zM19 5h2v1H19zM3 6h2v1H3zM7 6h2v1H7zM11 6h6v1H11zM19 6h2v1H19zM3 7h2v1H3zM7 7h2v1H7zM11 7h6v1H11zM19 7h2v1H19zM3 8h2v1H3zM7 8h2v1H7zM11 8h6v1H11zM19 8h2v1H19zM3 9h2v1H3zM7 9h2v1H7zM11 9h2v1H11zM15 9h2v1H15zM19 9h2v1H19zM3 10h2v1H3zM7 10h2v1H7zM11 10h1v1H11zM16 10h1v1H16zM19 10h2v1H19zM3 11h2v1H3zM7 11h2v1H7zM19 11h2v1H19zM3 12h2v1H3zM7 12h2v1H7zM19 12h2v1H19zM3 13h2v1H3zM7 13h2v1H7zM19 13h2v1H19zM3 14h2v1H3zM7 14h2v1H7zM11 14h5v1H11zM19 14h2v1H19zM3 15h2v1H3zM7 15h2v1H7zM11 15h5v1H11zM19 15h2v1H19zM3 16h2v1H3zM7 16h2v1H7zM19 16h2v1H19zM3 17h2v1H3zM7 17h2v1H7zM19 17h2v1H19zM3 18h2v1H3zM7 18h2v1H7zM11 18h3v1H11zM19 18h2v1H19zM3 19h2v1H3zM7 19h2v1H7zM11 19h3v1H11zM19 19h2v1H19zM3 20h18v1H3zM4 21h16v1H4z",
  tasks: "M4 3h16v1H4zM3 4h18v1H3zM3 5h2v1H3zM19 5h2v1H19zM3 6h2v1H3zM19 6h2v1H19zM3 7h2v1H3zM19 7h2v1H19zM3 8h2v1H3zM19 8h2v1H19zM3 9h2v1H3zM19 9h2v1H19zM3 10h2v1H3zM19 10h2v1H19zM3 11h2v1H3zM19 11h2v1H19zM3 12h2v1H3zM19 12h2v1H19zM3 13h2v1H3zM19 13h2v1H19zM3 14h2v1H3zM19 14h2v1H19zM3 15h2v1H3zM19 15h2v1H19zM3 16h2v1H3zM19 16h2v1H19zM3 17h2v1H3zM19 17h2v1H19zM3 18h2v1H3zM19 18h2v1H19zM3 19h18v1H3zM4 20h16v1H4z",
  drive: "M2 4h8v1H2zM2 5h8v1H2zM2 6h11v1H2zM2 7h11v1H2zM2 8h20v1H2zM2 9h20v1H2zM2 10h2v1H2zM20 10h2v1H20zM2 11h2v1H2zM20 11h2v1H20zM2 12h2v1H2zM20 12h2v1H20zM2 13h2v1H2zM20 13h2v1H20zM2 14h2v1H2zM20 14h2v1H20zM2 15h2v1H2zM20 15h2v1H20zM2 16h2v1H2zM20 16h2v1H20zM2 17h2v1H2zM20 17h2v1H20zM2 18h20v1H2zM2 19h20v1H2z",
  docs: "M9 2h11v1H9zM8 3h13v1H8zM19 4h2v1H19zM19 5h2v1H19zM4 6h13v1H4zM19 6h2v1H19zM3 7h15v1H3zM19 7h2v1H19zM3 8h2v1H3zM16 8h2v1H16zM19 8h2v1H19zM3 9h2v1H3zM16 9h2v1H16zM19 9h2v1H19zM3 10h2v1H3zM7 10h7v1H7zM16 10h2v1H16zM19 10h2v1H19zM3 11h2v1H3zM7 11h7v1H7zM16 11h2v1H16zM19 11h2v1H19zM3 12h2v1H3zM16 12h2v1H16zM19 12h2v1H19zM3 13h2v1H3zM7 13h7v1H7zM16 13h2v1H16zM19 13h2v1H19zM3 14h2v1H3zM7 14h7v1H7zM16 14h2v1H16zM19 14h2v1H19zM3 15h2v1H3zM16 15h2v1H16zM19 15h2v1H19zM3 16h2v1H3zM7 16h5v1H7zM16 16h2v1H16zM19 16h2v1H19zM3 17h2v1H3zM7 17h5v1H7zM16 17h2v1H16zM19 17h2v1H19zM3 18h2v1H3zM16 18h2v1H16zM19 18h1v1H19zM3 19h15v1H3zM4 20h13v1H4z",
  sheets: "M4 3h16v1H4zM3 4h18v1H3zM3 5h2v1H3zM11 5h2v1H11zM19 5h2v1H19zM3 6h2v1H3zM11 6h2v1H11zM19 6h2v1H19zM3 7h2v1H3zM11 7h2v1H11zM19 7h2v1H19zM3 8h2v1H3zM11 8h2v1H11zM19 8h2v1H19zM3 9h18v1H3zM3 10h18v1H3zM3 11h2v1H3zM11 11h2v1H11zM19 11h2v1H19zM3 12h2v1H3zM11 12h2v1H11zM19 12h2v1H19zM3 13h2v1H3zM11 13h2v1H11zM19 13h2v1H19zM3 14h2v1H3zM11 14h2v1H11zM19 14h2v1H19zM3 15h18v1H3zM3 16h18v1H3zM3 17h2v1H3zM11 17h2v1H11zM19 17h2v1H19zM3 18h2v1H3zM11 18h2v1H11zM19 18h2v1H19zM3 19h18v1H3zM4 20h16v1H4z",
  settings: "M10 2h4v1H10zM10 3h4v1H10zM10 4h4v1H10zM10 5h4v1H10zM8 6h8v1H8zM7 7h10v1H7zM6 8h12v1H6zM6 9h5v1H6zM13 9h5v1H13zM2 10h8v1H2zM14 10h8v1H14zM2 11h7v1H2zM15 11h7v1H15zM2 12h7v1H2zM15 12h7v1H15zM2 13h8v1H2zM14 13h8v1H14zM6 14h5v1H6zM13 14h5v1H13zM6 15h12v1H6zM7 16h10v1H7zM8 17h8v1H8zM10 18h4v1H10zM10 19h4v1H10zM10 20h4v1H10zM10 21h4v1H10z",
  search: "M9 3h2v1H9zM6 4h8v1H6zM5 5h10v1H5zM4 6h4v1H4zM12 6h4v1H12zM4 7h3v1H4zM13 7h3v1H13zM4 8h2v1H4zM14 8h2v1H14zM3 9h3v1H3zM14 9h3v1H14zM3 10h3v1H3zM14 10h3v1H14zM4 11h2v1H4zM14 11h2v1H14zM4 12h3v1H4zM13 12h3v1H13zM4 13h4v1H4zM12 13h4v1H12zM5 14h11v1H5zM6 15h11v1H6zM9 16h2v1H9zM15 16h3v1H15zM16 17h3v1H16zM17 18h3v1H17zM18 19h3v1H18zM19 20h2v1H19z",
};

/** Crisp 24px pixel glyphs for the rail: the six products, Home, Search and Settings. */
export function RailGlyph({ id, size = 24 }: { id: RailId | "settings" | "search"; size?: number }) {
  if (id === "tasks") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true" fill="currentColor">
        <path d={RAIL_PATHS.tasks} />
        <path d="M7 12l4 4 7-8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true" fill="currentColor">
      <path d={RAIL_PATHS[id]} />
    </svg>
  );
}
