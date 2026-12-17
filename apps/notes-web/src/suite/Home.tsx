import { useEffect, useMemo, useState } from "react";
import { AppGlyph } from "../AppMenu";
import { handOffTo } from "../cross";
import type { Me } from "../api";
import { docText, excerpt, fmtWhen, kindOf, SheetThumb } from "./bits";
import { readAll, write, isFile, type Item } from "./storage";

type NoteRec = { id: string; version: number; data: { title?: string; body?: string; updated?: number; icon?: string } };
type JournalRec = { id: string; version: number; data: { day?: string; body?: string; updated?: number; journal?: string } };
type TaskRec = { id: string; version: number; data: { type?: string; title?: string; done?: number | null; due?: string | null; priority?: number; list?: string } };
type Widgets = { journal: boolean; tasks: boolean; capture: boolean };

const WIDGET_KEY = "prefill-home-widgets";
const loadWidgets = (): Widgets => {
  try {
    const v = JSON.parse(localStorage.getItem(WIDGET_KEY) ?? "null");
    return { journal: v?.journal !== false, tasks: v?.tasks !== false, capture: v?.capture !== false };
  } catch {
    return { journal: true, tasks: true, capture: true };
  }
};

const APPS: { id: "notes" | "journal" | "tasks" | "drive" | "docs" | "sheets"; name: string; accent: string; blurb: string }[] = [
  { id: "notes", name: "Notes", accent: "#E6BE58", blurb: "Pages and drawings" },
  { id: "journal", name: "Journal", accent: "#E89570", blurb: "Daily pages" },
  { id: "tasks", name: "Tasks", accent: "#69BE89", blurb: "Lists and focus" },
  { id: "drive", name: "Drive", accent: "#72A8E8", blurb: "Files and folders" },
  { id: "docs", name: "Docs", accent: "#A48BEA", blurb: "Documents" },
  { id: "sheets", name: "Sheets", accent: "#4DC5B1", blurb: "Spreadsheets" },
];

function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Prefill Home: an optional signed-in dashboard inside the suite. Everything is decrypted in this
 * browser from the same unlocked vault; nothing here is sent anywhere.
 */
export function HomeDashboard({ me, items, onOpenItem }: { me: Me; items: Item[]; onOpenItem: (item: Item) => void }) {
  const [widgets, setWidgets] = useState<Widgets>(loadWidgets);
  const [notes, setNotes] = useState<NoteRec[]>([]);
  const [journals, setJournals] = useState<JournalRec[]>([]);
  const [tasks, setTasks] = useState<TaskRec[]>([]);
  const [capture, setCapture] = useState("");
  const [saved, setSaved] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now] = useState(() => new Date());
  const today = todayKey(now);

  useEffect(() => {
    let live = true;
    void Promise.allSettled([readAll("notes"), readAll("journal"), readAll("tasks")]).then(([n, j, t]) => {
      if (!live) return;
      if (n.status === "fulfilled") setNotes(n.value.filter((r) => r.data.type === "page" && !r.data.trash) as unknown as NoteRec[]);
      if (j.status === "fulfilled") setJournals(j.value.filter((r) => r.data.type === "page" && typeof r.data.day === "string") as unknown as JournalRec[]);
      if (t.status === "fulfilled") setTasks(t.value.filter((r) => r.data.type === "task") as unknown as TaskRec[]);
    });
    return () => {
      live = false;
    };
  }, []);

  const saveWidgets = (next: Widgets) => {
    setWidgets(next);
    try {
      localStorage.setItem(WIDGET_KEY, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };

  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const name = me.user.email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const dateLine = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  const recentNotes = useMemo(() => [...notes].sort((a, b) => (b.data.updated ?? 0) - (a.data.updated ?? 0)), [notes]);
  const recentJournal = useMemo(() => [...journals].sort((a, b) => (b.data.updated ?? 0) - (a.data.updated ?? 0)), [journals]);
  const docs = useMemo(() => items.filter((i) => i.data.type === "docs" && !i.data.driveTrash).sort((a, b) => (b.data.updated ?? b.data.created) - (a.data.updated ?? a.data.created)), [items]);
  const sheets = useMemo(() => items.filter((i) => i.data.type === "sheets" && !i.data.driveTrash).sort((a, b) => (b.data.updated ?? b.data.created) - (a.data.updated ?? a.data.created)), [items]);
  const files = useMemo(() => items.filter((i) => isFile(i) && !i.data.driveTrash).sort((a, b) => (b.data.updated ?? b.data.created) - (a.data.updated ?? a.data.created)), [items]);

  type Card = { key: string; kind: string; app: string; title: string; preview: React.ReactNode; meta: string; when: number; open: () => void };
  const cards: Card[] = [];
  if (recentNotes[0])
    cards.push({
      key: "note:" + recentNotes[0].id,
      kind: "note",
      app: "Notes",
      title: recentNotes[0].data.title || "Untitled",
      preview: excerpt(recentNotes[0].data.body ?? "", 120) || "Empty page",
      meta: "Notes",
      when: recentNotes[0].data.updated ?? 0,
      open: () => void handOffTo("notes", `/notes/#${recentNotes[0].id}`),
    });
  if (docs[0])
    cards.push({
      key: "doc:" + docs[0].id,
      kind: "doc",
      app: "Docs",
      title: docs[0].data.name,
      preview: excerpt(docText(docs[0].data), 120) || "Empty document",
      meta: "Docs",
      when: docs[0].data.updated ?? docs[0].data.created,
      open: () => onOpenItem(docs[0]),
    });
  if (sheets[0])
    cards.push({
      key: "sheet:" + sheets[0].id,
      kind: "sheet",
      app: "Sheets",
      title: sheets[0].data.name,
      preview: <SheetThumb data={sheets[0].data} version={sheets[0].version} />,
      meta: "Sheets",
      when: sheets[0].data.updated ?? sheets[0].data.created,
      open: () => onOpenItem(sheets[0]),
    });
  if (widgets.journal && recentJournal[0])
    cards.push({
      key: "journal:" + recentJournal[0].id,
      kind: "journal",
      app: "Journal",
      title: new Date(recentJournal[0].data.day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }),
      preview: excerpt(recentJournal[0].data.body ?? "", 120) || "A page with pictures",
      meta: "Journal",
      when: recentJournal[0].data.updated ?? 0,
      open: () => void handOffTo("journal", `/journal/#${recentJournal[0].id}`),
    });
  if (files[0])
    cards.push({
      key: "file:" + files[0].id,
      kind: kindOf(files[0]),
      app: "Drive",
      title: files[0].data.name,
      preview: `${kindOf(files[0]) === "image" ? "Image" : "File"} · ${files[0].data.size ? Math.max(1, Math.round(files[0].data.size / 1024)) + " KB" : "Drive"}`,
      meta: "Drive",
      when: files[0].data.updated ?? files[0].data.created,
      open: () => onOpenItem(files[0]),
    });
  const top = cards.sort((a, b) => b.when - a.when).slice(0, 4);

  const openTasks = tasks.filter((t) => t.data.done === null || t.data.done === undefined);
  const todayTasks = openTasks.filter((t) => t.data.due !== null && t.data.due !== undefined && t.data.due <= today).sort((a, b) => (a.data.priority ?? 0) < (b.data.priority ?? 0) ? 1 : -1);
  const doneToday = tasks.filter((t) => typeof t.data.done === "number" && todayKey(new Date(t.data.done)) === today);
  const totalToday = todayTasks.length + doneToday.length;

  async function toggleTask(t: TaskRec) {
    const nowMs = Date.now();
    const next = { ...t.data, done: t.data.done === null || t.data.done === undefined ? nowMs : null, updated: nowMs };
    setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, data: next } : x)));
    try {
      const res = await write({ id: t.id, source: "tasks", version: t.version, data: next as unknown as Item["data"] });
      setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, version: res.version, data: next } : x)));
    } catch {
      setTasks((all) => all.map((x) => (x.id === t.id ? t : x)));
      setError("Could not update the task. Try again.");
    }
  }

  async function saveCapture() {
    const text = capture.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    const id = crypto.randomUUID();
    const nowMs = Date.now();
    const firstLine = text.split("\n")[0].replace(/^#+\s*/, "").trim();
    const data = { type: "page", notebook: "", title: firstLine.slice(0, 120) || "Untitled", body: text, created: nowMs, updated: nowMs };
    try {
      await write({ id, source: "notes", version: 0, data: data as unknown as Item["data"] });
      setNotes((all) => [{ id, version: 1, data }, ...all]);
      setCapture("");
      setSaved({ id, text: firstLine });
    } catch {
      setError("Could not save the note. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home-dash">
      <div className="home-head">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">Prefill · Home</p>
          <h1 className="mt-1 text-[30px] leading-tight font-semibold tracking-[-0.03em] max-md:text-[25px]">
            {greeting}, {name}
          </h1>
          <p className="mt-1 text-[13.5px] text-muted">{dateLine}</p>
        </div>
        <details className="home-customize">
          <summary className="action h-8">Customize</summary>
          <div className="home-customize-panel">
            <label><input type="checkbox" checked={widgets.journal} onChange={(e) => saveWidgets({ ...widgets, journal: e.target.checked })} /> Show journal entries</label>
            <label><input type="checkbox" checked={widgets.tasks} onChange={(e) => saveWidgets({ ...widgets, tasks: e.target.checked })} /> Show Today tasks</label>
            <label><input type="checkbox" checked={widgets.capture} onChange={(e) => saveWidgets({ ...widgets, capture: e.target.checked })} /> Show Quick capture</label>
          </div>
        </details>
      </div>

      <div className="home-apps" role="navigation" aria-label="Apps">
        {APPS.map((a) => {
          const isSuite = ["drive", "docs", "sheets"].includes(a.id);
          const active = a.id === "drive";
          const inner = (
            <>
              <span className="home-app-dot" style={{ background: a.accent }} />
              <span className="home-app-name"><AppGlyph id={a.id} size={15} /> {a.name}</span>
              <span className="home-app-blurb">{a.blurb}</span>
            </>
          );
          return active ? (
            <span key={a.id} className="home-app" aria-current="page">{inner}</span>
          ) : (
            <a
              key={a.id}
              href={`/${a.id}/`}
              className="home-app"
              onClick={(e) => {
                if (isSuite || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                if (a.id === "notes" || a.id === "journal" || a.id === "tasks") void handOffTo(a.id);
              }}
            >
              {inner}
            </a>
          );
        })}
      </div>

      <section aria-labelledby="home-continue" className="home-section">
        <div className="home-section-head">
          <h2 id="home-continue" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Continue where you left off</h2>
        </div>
        {top.length === 0 ? (
          <p className="home-empty">Nothing here yet. Create a note or document and it will wait for you here.</p>
        ) : (
          <div className="home-cards">
            {top.map((c) => (
              <button key={c.key} type="button" className="home-card" onClick={c.open} data-kind={c.kind}>
                <span className="home-card-top">
                  <span className="home-card-app">{c.app}</span>
                  <span className="home-card-when">{c.when ? fmtWhen(c.when) : ""}</span>
                </span>
                <span className="home-card-title">{c.title}</span>
                <span className="home-card-preview">{c.preview}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="home-grid">
        {widgets.tasks && (
          <section aria-labelledby="home-today" className="home-panel">
            <div className="home-panel-head">
              <h2 id="home-today" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Today</h2>
              <span className="home-meter" aria-label={`${doneToday.length} of ${totalToday} done today`}>
                {Array.from({ length: Math.min(10, Math.max(totalToday, 0)) }, (_, i) => (
                  <i key={i} className={i < Math.round((doneToday.length / Math.max(1, totalToday)) * Math.min(10, totalToday)) ? "on" : ""} />
                ))}
              </span>
              <span className="font-mono text-[11.5px] text-muted">{doneToday.length}/{totalToday}</span>
            </div>
            {todayTasks.length === 0 ? (
              <p className="home-empty small">{doneToday.length ? "All done for today. Nice work." : "Nothing due today."}</p>
            ) : (
              <ul className="home-tasks">
                {todayTasks.slice(0, 5).map((t) => (
                  <li key={t.id}>
                    <button type="button" className="home-task-check" aria-label={`Complete ${t.data.title}`} aria-pressed={false} onClick={() => void toggleTask(t)}>
                      <span aria-hidden />
                    </button>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px]">{t.data.title || "Untitled"}</span>
                      <span className="font-mono text-[10.5px] text-muted">
                        {t.data.due === today ? "Today" : "Overdue"}
                        {(t.data.priority ?? 0) > 0 ? ` · P${t.data.priority}` : ""}
                      </span>
                    </span>
                    <button type="button" className="home-link" onClick={() => void handOffTo("tasks", `/tasks/#${t.id}`)}>
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="home-panel-foot" onClick={() => void handOffTo("tasks")}>
              Open Tasks →
            </button>
          </section>
        )}

        {widgets.capture && (
          <section aria-labelledby="home-capture" className="home-panel">
            <div className="home-panel-head">
              <h2 id="home-capture" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Quick capture</h2>
              <span className="font-mono text-[10.5px] text-muted">saves to Notes</span>
            </div>
            <textarea
              aria-label="Quick capture: what's on your mind?"
              value={capture}
              onChange={(e) => {
                setCapture(e.target.value);
                setSaved(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void saveCapture();
                }
              }}
              rows={4}
              placeholder="What's on your mind? The first line becomes the note title."
              className="home-capture"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className="solid h-9 px-3.5 text-[13px]" disabled={!capture.trim() || busy} onClick={() => void saveCapture()}>
                {busy ? "Saving…" : "Save note"}
              </button>
              {saved && (
                <span role="status" className="font-mono text-[11.5px] text-muted">
                  Saved to Notes ·{" "}
                  <button type="button" className="underline" onClick={() => void handOffTo("notes", `/notes/#${saved.id}`)}>
                    Open
                  </button>
                </span>
              )}
            </div>
          </section>
        )}
      </div>

      {error && (
        <p role="alert" className="home-error">
          {error}
        </p>
      )}

      <p className="home-lock">
        <svg width="12" height="12" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden>
          <path d="M3 1h6v1H3zM2 2h1v3H2zM9 2h1v3H9zM2 5h8v6H2zM5 7h2v2H5z" fill="currentColor" />
        </svg>
        Encrypted · everything above was decrypted in this browser
      </p>
    </div>
  );
}
