import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../icons";
import { isCanvas, searchText } from "../notes/page";
import { pathOf, type Folder } from "../notes/tree";
import type { Entry, Page } from "../notes/types";

export type Command = { id: string; label: string; icon: IconName; hint?: string; run: () => void };

type Row =
  | { kind: "command"; key: string; label: string; icon: IconName; hint?: string; sub?: string; run: () => void }
  | { kind: "page"; key: string; label: string; icon: IconName; sub: string; run: () => void };

/** Subsequence match: every letter of the query appears in order. Lower is better, null is no match. */
function fuzzy(text: string, q: string): number | null {
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct !== -1) return direct === 0 ? 0 : 1 + direct / 100;
  let at = -1;
  let gaps = 0;
  for (const ch of q) {
    const n = t.indexOf(ch, at + 1);
    if (n === -1) return null;
    gaps += at === -1 ? 0 : n - at - 1;
    at = n;
  }
  return 2 + gaps / 100;
}

/**
 * The command palette: one box that opens pages (by title, or by what is written in them) and runs
 * commands. Everything is matched here, in memory, over the decrypted notes; nothing leaves the browser.
 * Type `>` first to see only commands.
 */
export function Palette({
  pages,
  folders,
  commands,
  onOpen,
  onClose,
}: {
  pages: Entry<Page>[];
  folders: Folder[];
  commands: Command[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState("");
  const [kind, setKind] = useState("");
  const [days, setDays] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  const rows = useMemo<Row[]>(() => {
    const onlyCommands = query.startsWith(">");
    const q = (onlyCommands ? query.slice(1) : query).trim().toLowerCase();
    const filtered = pages.filter(
      (p) =>
        (!folder || pathOf(folders, p.data.notebook).some((f) => f.id === folder)) &&
        (!kind || (p.data.kind ?? "text") === kind) &&
        (!days || Date.now() - p.data.updated <= Number(days) * 86400000),
    );
    const cmd = (c: Command): Row => ({ kind: "command", key: `c:${c.id}`, label: c.label, icon: c.icon, hint: c.hint, run: c.run });
    const page = (p: Entry<Page>, sub: string): Row => ({
      kind: "page",
      key: `p:${p.id}`,
      label: p.data.title || "Untitled",
      icon: isCanvas(p.data) ? "canvas" : "file",
      sub,
      run: () => onOpen(p.id),
    });
    const where = (p: Entry<Page>) =>
      pathOf(folders, p.data.notebook)
        .map((f) => f.data.name)
        .join(" / ");

    if (!q) {
      const recent = filtered.sort((a, b) => b.data.updated - a.data.updated).map((p) => page(p, where(p)));
      return onlyCommands ? commands.map(cmd) : recent;
    }
    const scored: { row: Row; score: number }[] = [];
    if (onlyCommands)
      for (const c of commands) {
        const s = fuzzy(c.label, q);
        if (s !== null) scored.push({ row: cmd(c), score: s + 0.5 });
      }
    if (!onlyCommands) {
      for (const p of filtered) {
        const s = fuzzy(p.data.title || "Untitled", q);
        if (s !== null) {
          scored.push({ row: page(p, where(p)), score: s });
          continue;
        }
        const text = searchText(p.data);
        const i = text.toLowerCase().indexOf(q);
        if (i === -1) continue;
        const from = Math.max(0, i - 30);
        scored.push({ row: page(p, (from > 0 ? "…" : "") + text.slice(from, i + q.length + 50)), score: 10 });
      }
    }
    return scored
      .sort((a, b) => a.score - b.score)
      .map((x) => x.row)
      .slice(0, 50);
  }, [folder, kind, days, query, pages, folders, commands, onOpen]);

  useEffect(() => {
    setAt(0);
  }, [query, folder, kind, days]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at, rows]);

  const choose = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    row.run();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[6dvh]" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div aria-hidden className="enter-fade pointer-events-none absolute inset-0 bg-ink/20" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        style={{ filter: "drop-shadow(4px 4px 0 var(--color-ink))" }}
        className="enter relative w-full max-w-[560px]"
      >
        <div className="notch bg-ink p-[1px]">
          <div className="notch bg-paper">
            <div className="flex h-11 items-center gap-2.5 border-b border-hair px-3.5">
              <Icon name="search" className="text-muted" />
              <input
                autoFocus
                role="combobox"
                aria-expanded="true"
                aria-controls="palette-list"
                aria-activedescendant={rows[at] ? `palette-${at}` : undefined}
                aria-label="Search pages or type > for commands"
                placeholder="Search pages, or type > for commands"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    onClose();
                  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    if (rows.length) setAt((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    choose(rows[at]);
                  }
                }}
                className="h-full min-w-0 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-muted"
              />
              <button aria-label="Close search" onClick={onClose} className="size-10">
                ×
              </button>
            </div>
            <div className="flex flex-wrap gap-2 border-b border-hair p-2">
              <button className="action" aria-pressed={!query.startsWith(">")} onClick={() => setQuery(query.replace(/^>/, ""))}>
                Notes
              </button>
              <button className="action" aria-pressed={query.startsWith(">")} onClick={() => setQuery(">" + query.replace(/^>/, ""))}>
                Commands
              </button>
              {!query.startsWith(">") && (
                <div className="grid w-full grid-cols-3 gap-1 text-xs [&>select]:h-9 [&>select]:min-w-0 [&>select]:border [&>select]:border-hair [&>select]:bg-paper">
                  <select aria-label="Folder" value={folder} onChange={(e) => setFolder(e.target.value)}>
                    <option value="">All folders</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {pathOf(folders, f.id)
                          .map((x) => x.data.name)
                          .join(" / ")}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option value="">All types</option>
                    <option value="text">Notes</option>
                    <option value="canvas">Drawings</option>
                    <option value="pdf">PDFs</option>
                  </select>
                  <select aria-label="Modified" value={days} onChange={(e) => setDays(e.target.value)}>
                    <option value="">Any time</option>
                    <option value="1">Last day</option>
                    <option value="7">Last week</option>
                    <option value="30">Last month</option>
                  </select>
                </div>
              )}
            </div>
            <ul id="palette-list" ref={list} role="listbox" aria-label="Results" className="max-h-[min(380px,calc(90dvh-160px))] overflow-y-auto py-1">
              {rows.length === 0 && <li className="px-4 py-6 text-center font-mono text-[12px] text-muted">No matches</li>}
              {rows.map((r, i) => (
                <li
                  key={r.key}
                  id={`palette-${i}`}
                  role="option"
                  aria-selected={i === at}
                  onPointerMove={() => setAt(i)}
                  onClick={() => choose(r)}
                  className={`flex h-9 pointer-coarse:h-11 cursor-pointer items-center gap-3 px-3.5 text-[13.5px] ${i === at ? "bg-ink text-paper" : ""}`}
                >
                  <Icon name={r.icon} />
                  <span className="max-w-full truncate font-medium">{r.label}</span>
                  {r.kind === "page" && r.sub && (
                    <span className={`min-w-0 flex-1 truncate text-[12px] ${i === at ? "opacity-70" : "text-muted"}`}>{r.sub}</span>
                  )}
                  {r.kind === "command" && <span className="flex-1" />}
                  {r.kind === "command" && <span className="font-mono text-[11px] opacity-60">{r.hint ?? "command"}</span>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
