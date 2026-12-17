import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AppGlyph } from "../AppMenu";
import { handOffTo } from "../cross";
import type { Me } from "../api";
import { docText, excerpt, fmtWhen, kindOf, SheetThumb, ImageThumb, FileGlyph } from "./bits";
import { loadPrivacy, savePrivacy, type HomePrivacy } from "./privacy";
import { readAll, write, isFile, type Item } from "./storage";

type NoteRec = { id: string; version: number; data: { title?: string; body?: string; updated?: number; created?: number; icon?: string; starred?: boolean } };
type JournalRec = { id: string; version: number; data: { day?: string; body?: string; updated?: number; journal?: string; starred?: boolean } };
type TaskRec = {
  id: string;
  version: number;
  data: { type?: string; title?: string; done?: number | null; due?: string | null; priority?: number; list?: string; time?: string | null; updated?: number; created?: number };
};
type WidgetId = "today" | "capture" | "continue" | "favorites";
type Widgets = { journal: boolean; tasks: boolean; capture: boolean; layout: WidgetId[] };

const WIDGET_KEY = "prefill-home-widgets";
const LAYOUT_DEFAULT: WidgetId[] = ["today", "capture", "continue", "favorites"];
const WIDGET_META: Record<WidgetId, { name: string; hint: string; fixed?: boolean }> = {
  today: { name: "Today's tasks", hint: "Due today and overdue" },
  capture: { name: "Quick capture", hint: "Notes and tasks" },
  continue: { name: "Continue working", hint: "Recent items from every app", fixed: true },
  favorites: { name: "Favorites", hint: "Starred across all six apps" },
};

const loadWidgets = (): Widgets => {
  try {
    const v = JSON.parse(localStorage.getItem(WIDGET_KEY) ?? "null");
    const stored = Array.isArray(v?.layout) ? v.layout.filter((x: unknown): x is WidgetId => typeof x === "string" && x in WIDGET_META) : [];
    const layout = [...new Set([...stored, ...LAYOUT_DEFAULT])].filter((x): x is WidgetId => x in WIDGET_META);
    return { journal: v?.journal !== false, tasks: v?.tasks !== false, capture: v?.capture !== false, layout };
  } catch {
    return { journal: true, tasks: true, capture: true, layout: LAYOUT_DEFAULT };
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
const ACCENT = Object.fromEntries(APPS.map((a) => [a.id, a.accent])) as Record<string, string>;

/** Notes store drawings and embeds as JSON in the body; previews only show real writing. */
function noteText(body?: string): string {
  const t = (body ?? "").trim();
  if (!t) return "";
  if (t.startsWith("{") || t.startsWith("[")) return "";
  return t.replace(/::[a-z]+\[[^\]]*\]/gi, " ").replace(/\s+/g, " ").trim();
}

function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const dayTitle = (day: string) => new Date(day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/**
 * Today's progress, calculated the same way as Tasks: a task counts when it is due today, or
 * when it was finished today and was due today, earlier or with no date at all.
 */
export function tasksToday(tasks: TaskRec[], today: string) {
  let total = 0;
  let finished = 0;
  for (const t of tasks) {
    const d = t.data;
    const done = typeof d.done === "number";
    const doneToday = done && todayKey(new Date(d.done as number)) === today;
    const due = d.due ?? null;
    const forToday = due === today || (doneToday && (due === null || due <= today));
    if (forToday) {
      total++;
      if (done) finished++;
    }
  }
  return { total, finished };
}

/**
 * Prefill Home: the signed-in dashboard for the whole suite. Everything is decrypted in this
 * browser from the same unlocked vault; nothing here is sent anywhere.
 */
export function HomeDashboard({ me, items, onOpenItem, search = "" }: { me: Me; items: Item[]; onOpenItem: (item: Item) => void; search?: string }) {
  const [widgets, setWidgets] = useState<Widgets>(loadWidgets);
  const [privacy, setPrivacy] = useState<HomePrivacy>(loadPrivacy);
  const [revealed, setRevealed] = useState(false);
  const [notes, setNotes] = useState<NoteRec[]>([]);
  const [journals, setJournals] = useState<JournalRec[]>([]);
  const [tasks, setTasks] = useState<TaskRec[]>([]);
  const [capture, setCapture] = useState("");
  const [captureKind, setCaptureKind] = useState<"note" | "task">("note");
  const [saved, setSaved] = useState<{ id: string; text: string; kind: "note" | "task" } | null>(null);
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
  const updatePrivacy = (next: HomePrivacy) => {
    setPrivacy(next);
    savePrivacy(next);
    if (next.privateMode) setRevealed(false);
  };
  const moveWidget = (id: WidgetId, dir: -1 | 1) => {
    const layout = [...widgets.layout];
    const i = layout.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= layout.length) return;
    [layout[i], layout[j]] = [layout[j], layout[i]];
    saveWidgets({ ...widgets, layout });
  };

  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const name = me.user.email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const dateLine = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const privateMode = privacy.privateMode;
  const journalTextVisible = !privateMode && (privacy.journalPreviews || revealed);
  const canRevealJournal = !privateMode && !privacy.journalPreviews;

  const recentNotes = useMemo(() => [...notes].sort((a, b) => (b.data.updated ?? b.data.created ?? 0) - (a.data.updated ?? a.data.created ?? 0)), [notes]);
  const recentJournal = useMemo(() => [...journals].sort((a, b) => (b.data.updated ?? 0) - (a.data.updated ?? 0)), [journals]);
  const docs = useMemo(
    () => items.filter((i) => i.data.type === "docs" && !i.data.driveTrash).sort((a, b) => (b.data.updated ?? b.data.created) - (a.data.updated ?? a.data.created)),
    [items],
  );
  const sheets = useMemo(
    () => items.filter((i) => i.data.type === "sheets" && !i.data.driveTrash).sort((a, b) => (b.data.updated ?? b.data.created) - (a.data.updated ?? a.data.created)),
    [items],
  );
  const files = useMemo(() => items.filter((i) => isFile(i) && !i.data.driveTrash).sort((a, b) => (b.data.updated ?? b.data.created) - (a.data.updated ?? a.data.created)), [items]);

  type Card = {
    key: string;
    kind: string;
    appId: "notes" | "journal" | "tasks" | "drive" | "docs" | "sheets";
    app: string;
    title: string;
    preview: ReactNode;
    when: number;
    open: () => void;
    /** A temporary reveal/hide control for journal cards. */
    reveal?: { label: string; action: () => void };
    concealed?: boolean;
  };
  const cards: Card[] = [];
  if (recentNotes[0])
    cards.push({
      key: "note:" + recentNotes[0].id,
      kind: "note",
      appId: "notes",
      app: "Notes",
      title: recentNotes[0].data.title || "Untitled",
      preview: privateMode ? <Concealed>Hidden in Private mode</Concealed> : excerpt(noteText(recentNotes[0].data.body), 120) || "Empty page",
      when: recentNotes[0].data.updated ?? recentNotes[0].data.created ?? 0,
      open: () => void handOffTo("notes", `/notes/#${recentNotes[0].id}`),
      concealed: privateMode,
    });
  if (docs[0])
    cards.push({
      key: "doc:" + docs[0].id,
      kind: "doc",
      appId: "docs",
      app: "Docs",
      title: docs[0].data.name,
      preview: privateMode ? <Concealed>Hidden in Private mode</Concealed> : <DocLines text={docText(docs[0].data)} />,
      when: docs[0].data.updated ?? docs[0].data.created,
      open: () => onOpenItem(docs[0]),
      concealed: privateMode,
    });
  if (sheets[0])
    cards.push({
      key: "sheet:" + sheets[0].id,
      kind: "sheet",
      appId: "sheets",
      app: "Sheets",
      title: sheets[0].data.name,
      preview: privateMode ? <Concealed>Hidden in Private mode</Concealed> : <SheetThumb data={sheets[0].data} version={sheets[0].version} />,
      when: sheets[0].data.updated ?? sheets[0].data.created,
      open: () => onOpenItem(sheets[0]),
      concealed: privateMode,
    });
  if (widgets.journal && recentJournal[0]) {
    const j = recentJournal[0];
    const visible = journalTextVisible;
    cards.push({
      key: "journal:" + j.id,
      kind: "journal",
      appId: "journal",
      app: "Journal",
      title: dayTitle(j.data.day ?? ""),
      preview: privateMode ? (
        <Concealed>Hidden in Private mode</Concealed>
      ) : visible ? (
        excerpt(j.data.body ?? "", 120) || "A page with pictures"
      ) : (
        <Concealed>Hidden for privacy</Concealed>
      ),
      reveal: canRevealJournal ? { label: revealed ? "Hide preview" : "Reveal preview", action: () => setRevealed((v) => !v) } : undefined,
      concealed: !visible,
      when: j.data.updated ?? 0,
      open: () => void handOffTo("journal", `/journal/#${j.id}`),
    });
  }
  if (files[0]) {
    const f = files[0];
    const isImage = kindOf(f) === "image";
    cards.push({
      key: "file:" + f.id,
      kind: kindOf(f),
      appId: "drive",
      app: "Drive",
      title: f.data.name,
      preview: privateMode ? (
        <Concealed>Hidden in Private mode</Concealed>
      ) : isImage ? (
        <ImageThumb item={f} className="home-card-img" />
      ) : (
        <span className="home-file-preview">
          <FileGlyph kind={kindOf(f)} size={20} tile />
          {f.data.size ? `${Math.max(1, Math.round(f.data.size / 1024))} KB` : "File in Drive"}
        </span>
      ),
      when: f.data.updated ?? f.data.created,
      open: () => onOpenItem(f),
      concealed: privateMode,
    });
  }
  const top = cards.sort((a, b) => b.when - a.when).slice(0, 4);

  // Favorites: starred notes, journal entries, documents, spreadsheets and files.
  type Fav = { key: string; appId: Card["appId"]; app: string; title: string; open: () => void; concealed?: boolean };
  const favorites: Fav[] = [
    ...notes.filter((n) => n.data.starred).map((n) => ({ key: "n:" + n.id, appId: "notes" as const, app: "Notes", title: n.data.title || "Untitled", open: () => void handOffTo("notes", `/notes/#${n.id}`), concealed: privateMode })),
    ...journals.filter((j) => j.data.starred).map((j) => ({ key: "j:" + j.id, appId: "journal" as const, app: "Journal", title: dayTitle(j.data.day ?? ""), open: () => void handOffTo("journal", `/journal/#${j.id}`), concealed: true })),
    ...docs.filter((i) => i.data.star).map((i) => ({ key: "d:" + i.id, appId: "docs" as const, app: "Docs", title: i.data.name, open: () => onOpenItem(i) })),
    ...sheets.filter((i) => i.data.star).map((i) => ({ key: "s:" + i.id, appId: "sheets" as const, app: "Sheets", title: i.data.name, open: () => onOpenItem(i) })),
    ...files.filter((i) => i.data.star).map((i) => ({ key: "f:" + i.id, appId: "drive" as const, app: "Drive", title: i.data.name, open: () => onOpenItem(i) })),
  ].slice(0, 8);

  // Today's tasks: the list mirrors the Tasks app, and the meter uses the same calculation.
  const openTasks = tasks.filter((t) => typeof t.data.done !== "number");
  const todayTasks = openTasks
    .filter((t) => t.data.due !== null && t.data.due !== undefined && t.data.due <= today)
    .sort((a, b) => {
      const ad = a.data.due ?? "";
      const bd = b.data.due ?? "";
      if (ad !== bd) return ad < bd ? -1 : 1;
      if (a.data.time && b.data.time && a.data.time !== b.data.time) return a.data.time < b.data.time ? -1 : 1;
      if (a.data.time && !b.data.time) return -1;
      if (!a.data.time && b.data.time) return 1;
      return (b.data.priority ?? 0) - (a.data.priority ?? 0);
    });
  const progress = tasksToday(tasks, today);
  const meterCells = Math.min(10, Math.max(progress.total, 0));
  const meterOn = Math.round((progress.finished / Math.max(1, progress.total)) * meterCells);

  const query = search.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!query) return [];
    type Hit = { key: string; appId: Card["appId"]; app: string; title: string; sub: string; open: () => void };
    const out: Hit[] = [];
    const has = (...parts: (string | undefined)[]) => parts.some((p) => (p ?? "").toLowerCase().includes(query));
    for (const n of notes) if (has(n.data.title, privateMode ? "" : noteText(n.data.body))) out.push({ key: "sn:" + n.id, appId: "notes", app: "Notes", title: n.data.title || "Untitled", sub: privateMode ? "Note" : excerpt(noteText(n.data.body), 90) || "Empty page", open: () => void handOffTo("notes", `/notes/#${n.id}`) });
    for (const j of journals) {
      const title = dayTitle(j.data.day ?? "");
      if (has(title) || (journalTextVisible && has(j.data.body))) out.push({ key: "sj:" + j.id, appId: "journal", app: "Journal", title, sub: journalTextVisible ? excerpt(j.data.body ?? "", 90) : "Journal entry", open: () => void handOffTo("journal", `/journal/#${j.id}`) });
    }
    for (const d of docs) if (has(d.data.name, privateMode ? "" : docText(d.data))) out.push({ key: "sd:" + d.id, appId: "docs", app: "Docs", title: d.data.name, sub: privateMode ? "Document" : excerpt(docText(d.data), 90) || "Document", open: () => onOpenItem(d) });
    for (const s of sheets) if (has(s.data.name)) out.push({ key: "ss:" + s.id, appId: "sheets", app: "Sheets", title: s.data.name, sub: "Spreadsheet", open: () => onOpenItem(s) });
    for (const f of files) if (has(f.data.name)) out.push({ key: "sf:" + f.id, appId: "drive", app: "Drive", title: f.data.name, sub: kindOf(f) === "image" ? "Image" : "File", open: () => onOpenItem(f) });
    for (const t of tasks) if (has(t.data.title)) out.push({ key: "st:" + t.id, appId: "tasks", app: "Tasks", title: t.data.title || "Untitled", sub: typeof t.data.done === "number" ? "Done" : t.data.due ? `Due ${t.data.due}` : "Task", open: () => void handOffTo("tasks", `/tasks/#${t.id}`) });
    return out.slice(0, 14);
  }, [query, notes, journals, docs, sheets, files, tasks, privateMode, journalTextVisible]);

  async function toggleTask(t: TaskRec) {
    const nowMs = Date.now();
    const next = { ...t.data, done: typeof t.data.done === "number" ? null : nowMs, updated: nowMs };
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
    const lines = text.split("\n");
    const firstLine = lines[0].replace(/^#+\s*/, "").trim();
    try {
      if (captureKind === "task") {
        const data = {
          type: "task",
          title: firstLine.slice(0, 200) || "Untitled",
          notes: lines.slice(1).join("\n").trim(),
          list: "",
          due: null,
          time: null,
          priority: 0,
          repeat: null,
          remind: null,
          tags: [],
          subtasks: [],
          estimate: null,
          section: null,
          files: [],
          place: null,
          done: null,
          order: nowMs,
          created: nowMs,
          updated: nowMs,
        };
        await write({ id, source: "tasks", version: 0, data: data as unknown as Item["data"] });
        setTasks((all) => [{ id, version: 1, data: data as unknown as TaskRec["data"] }, ...all]);
        setCapture("");
        setSaved({ id, text: firstLine, kind: "task" });
      } else {
        const data = { type: "page", notebook: "", title: firstLine.slice(0, 120) || "Untitled", body: text, created: nowMs, updated: nowMs };
        await write({ id, source: "notes", version: 0, data: data as unknown as Item["data"] });
        setNotes((all) => [{ id, version: 1, data }, ...all]);
        setCapture("");
        setSaved({ id, text: firstLine, kind: "note" });
      }
    } catch {
      setError(captureKind === "task" ? "Could not add the task. Check your connection and try again." : "Could not save the note. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const todayPanel = widgets.tasks ? (
    <section key="today" aria-labelledby="home-today" className="home-panel" data-widget="today">
      <div className="home-panel-head">
        <h2 id="home-today" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Today's priorities</h2>
        <span className="home-meter" aria-label={`${progress.finished} of ${progress.total} done today`}>
          {Array.from({ length: meterCells }, (_, i) => (
            <i key={i} className={i < meterOn ? "on" : ""} />
          ))}
        </span>
        <span className="font-mono text-[11.5px] text-muted">{progress.finished}/{progress.total}</span>
      </div>
      {todayTasks.length === 0 ? (
        <p className="home-empty small">{progress.finished ? "All done for today. Nice work." : "Nothing due today."}</p>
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
                  {t.data.time ? ` · ${t.data.time}` : ""}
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
  ) : null;

  const capturePanel = widgets.capture ? (
    <section key="capture" aria-labelledby="home-capture" className="home-panel" data-widget="capture">
      <div className="home-panel-head">
        <h2 id="home-capture" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Quick capture</h2>
        <div className="home-capture-kind" role="group" aria-label="Save quick capture as">
          {(["note", "task"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={captureKind === k} onClick={() => setCaptureKind(k)}>
              {k === "note" ? "Note" : "Task"}
            </button>
          ))}
        </div>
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
        placeholder={captureKind === "task" ? "What needs doing? The first line becomes the task." : "What's on your mind? The first line becomes the note title."}
        className="home-capture"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="solid h-9 px-3.5 text-[13px]" disabled={!capture.trim() || busy} onClick={() => void saveCapture()}>
          {busy ? "Saving…" : captureKind === "task" ? "Add task" : "Save note"}
        </button>
        {saved && (
          <span role="status" className="font-mono text-[11.5px] text-muted">
            Saved to {saved.kind === "task" ? "Tasks" : "Notes"} ·{" "}
            <button type="button" className="underline" onClick={() => void handOffTo(saved.kind === "task" ? "tasks" : "notes", `/${saved.kind === "task" ? "tasks" : "notes"}/#${saved.id}`)}>
              Open
            </button>
          </span>
        )}
      </div>
    </section>
  ) : null;

  const continueSection = (
    <section key="continue" aria-labelledby="home-continue" className="home-section">
      <div className="home-section-head">
        <h2 id="home-continue" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Continue working</h2>
        {privateMode && (
          <span className="home-private-tag">
            <LockGlyph /> Private mode
          </span>
        )}
      </div>
      {top.length === 0 ? (
        <p className="home-empty">Nothing here yet. Create a note or document and it will wait for you here.</p>
      ) : (
        <div className="home-cards">
          {top.map((c) => (
            <div key={c.key} className={`home-card${c.concealed ? " is-concealed" : ""}`} data-kind={c.kind}>
              <button type="button" className="home-card-main" onClick={c.open}>
                <span className="home-card-top">
                  <span className="home-card-app">
                    <i className="home-card-dot" style={{ background: ACCENT[c.appId] }} />
                    <AppGlyph id={c.appId} size={13} /> {c.app}
                  </span>
                  <span className="home-card-when">{c.when ? fmtWhen(c.when) : ""}</span>
                </span>
                <span className="home-card-title">{c.title}</span>
                <span className="home-card-preview">{c.preview}</span>
              </button>
              {c.reveal && (
                <button type="button" className="home-card-reveal" onClick={c.reveal.action}>
                  {c.reveal.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const favoritesSection = (
    <section key="favorites" aria-labelledby="home-favorites" className="home-section">
      <div className="home-section-head">
        <h2 id="home-favorites" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Favorites</h2>
        <span className="font-mono text-[10.5px] text-muted">Starred across your apps</span>
      </div>
      {favorites.length === 0 ? (
        <p className="home-empty small">Star a note, document, sheet, file or journal entry and it will show up here.</p>
      ) : (
        <div className="home-favs">
          {favorites.map((f) => (
            <button key={f.key} type="button" className="home-fav" onClick={f.open} style={{ ["--fav" as string]: ACCENT[f.appId] }}>
              <span className="home-fav-app">
                <AppGlyph id={f.appId} size={13} /> {f.app}
              </span>
              <span className="home-fav-title">{f.title}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );

  // Lay the widgets out in the chosen order; Today and Quick capture share a row while they stay neighbours.
  const bodyNodes: ReactNode[] = [];
  let row: ReactNode[] = [];
  const flushRow = () => {
    if (!row.length) return;
    bodyNodes.push(
      <div key={"row" + bodyNodes.length} className="home-grid">
        {row}
      </div>,
    );
    row = [];
  };
  const panelNodes: Record<string, ReactNode | null> = { today: todayPanel, capture: capturePanel };
  for (const id of widgets.layout) {
    if (id === "today" || id === "capture") {
      const node = panelNodes[id];
      if (node) row.push(node);
      continue;
    }
    flushRow();
    bodyNodes.push(id === "continue" ? continueSection : favoritesSection);
  }
  flushRow();

  const meta = { user: me.user.email };

  return (
    <div className="home-dash" data-private={privateMode ? "true" : undefined} data-user={meta.user}>
      <div className="home-head">
        <div>
          <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.03em] max-md:text-[25px]">
            {greeting}, {name}
          </h1>
          <p className="mt-1 text-[13.5px] text-muted">{dateLine}</p>
        </div>
        <details className="home-customize">
          <summary className="action h-8">Customize</summary>
          <div className="home-customize-panel">
            <p className="home-customize-label">Privacy</p>
            <label>
              <input type="checkbox" checked={privacy.journalPreviews} disabled={privateMode} onChange={(e) => updatePrivacy({ ...privacy, journalPreviews: e.target.checked })} /> Show journal previews
            </label>
            <label>
              <input type="checkbox" checked={privacy.privateMode} onChange={(e) => updatePrivacy({ ...privacy, privateMode: e.target.checked })} /> Private mode
            </label>
            <p className="home-customize-hint">{privateMode ? "Previews are concealed across the suite while Private mode is on." : "Journal excerpts stay hidden on Home until you reveal them or turn previews on."}</p>
            <p className="home-customize-label">Widgets</p>
            {widgets.layout.map((id, i) => {
              const m = WIDGET_META[id];
              const checked = id === "today" ? widgets.tasks : id === "capture" ? widgets.capture : true;
              return (
                <div key={id} className="home-customize-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!!m.fixed}
                      onChange={(e) => {
                        if (id === "today") saveWidgets({ ...widgets, tasks: e.target.checked });
                        if (id === "capture") saveWidgets({ ...widgets, capture: e.target.checked });
                      }}
                    />
                    <span title={m.hint}>{m.name}</span>
                  </label>
                  <span className="home-customize-move">
                    <button type="button" aria-label={`Move ${m.name} up`} disabled={i === 0} onClick={() => moveWidget(id, -1)}>
                      ↑
                    </button>
                    <button type="button" aria-label={`Move ${m.name} down`} disabled={i === widgets.layout.length - 1} onClick={() => moveWidget(id, 1)}>
                      ↓
                    </button>
                  </span>
                </div>
              );
            })}
            <div className="home-customize-row">
              <label>
                <input type="checkbox" checked={widgets.journal} onChange={(e) => saveWidgets({ ...widgets, journal: e.target.checked })} />
                <span>Journal card</span>
              </label>
            </div>
          </div>
        </details>
      </div>

      <div className="home-apps" role="navigation" aria-label="Apps">
        {APPS.map((a) => {
          const isSuite = ["drive", "docs", "sheets"].includes(a.id);
          return (
            <a
              key={a.id}
              href={`/${a.id}/`}
              className="home-app"
              style={{ ["--app-accent" as string]: a.accent }}
              onClick={(e) => {
                if (isSuite || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                if (a.id === "notes" || a.id === "journal" || a.id === "tasks") void handOffTo(a.id);
              }}
            >
              <span className="home-app-dot" style={{ background: a.accent }} />
              <span className="home-app-name">
                <AppGlyph id={a.id} size={15} /> {a.name}
              </span>
              <span className="home-app-blurb">{a.blurb}</span>
            </a>
          );
        })}
      </div>

      {query ? (
        <section aria-labelledby="home-results" className="home-section">
          <div className="home-section-head">
            <h2 id="home-results" className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
              Search results · {hits.length}
            </h2>
            <span className="font-mono text-[10.5px] text-muted">across your six apps</span>
          </div>
          {hits.length === 0 ? (
            <p className="home-empty">Nothing matched “{search.trim()}”.</p>
          ) : (
            <ul className="home-results">
              {hits.map((h) => (
                <li key={h.key}>
                  <button type="button" className="home-result" onClick={h.open}>
                    <span className="home-result-app">
                      <i className="home-card-dot" style={{ background: ACCENT[h.appId] }} />
                      <AppGlyph id={h.appId} size={14} />
                      <span>{h.app}</span>
                    </span>
                    <span className="home-result-copy">
                      <b>{h.title}</b>
                      <small>{h.sub}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        bodyNodes
      )}

      {error && (
        <p role="alert" className="home-error">
          {error}
        </p>
      )}

      <p className="home-lock">
        <LockGlyph />
        Encrypted · everything above was decrypted in this browser
      </p>
    </div>
  );
}

function LockGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden>
      <path d="M3 1h6v1H3zM2 2h1v3H2zM9 2h1v3H9zM2 5h8v6H2zM5 7h2v2H5z" fill="currentColor" />
    </svg>
  );
}

function Concealed({ children }: { children: ReactNode }) {
  return (
    <span className="home-concealed">
      <svg width="12" height="12" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden>
        <path d="M3 1h6v1H3zM2 2h1v3H2zM9 2h1v3H9zM2 5h8v6H2zM5 7h2v2H5z" fill="currentColor" />
      </svg>
      {children}
    </span>
  );
}

function DocLines({ text }: { text: string }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 4);
  if (!lines.length) return <>Empty document</>;
  return (
    <span className="home-doc-lines" aria-hidden>
      <b>{lines[0].slice(0, 46)}</b>
      {lines.slice(1).map((l, i) => (
        <i key={i}>{l.slice(0, 56)}</i>
      ))}
    </span>
  );
}
