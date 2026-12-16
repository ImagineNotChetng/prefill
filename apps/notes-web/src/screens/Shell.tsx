import { Library, type LibraryView } from "./Library";
import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Me } from "../api";
import { useContextMenu } from "../ContextMenu";
import { Sash } from "../Sash";
import { Icon, type IconName } from "../icons";
import { useNotes, type SaveState } from "../notes/store";
import { safeName, saveAll, savedNote, unique } from "../download";
import { download, fileName } from "../notes/text";
import { MAX_IMPORT_BYTES, isImportable, parseImport } from "../notes/importer";
import { exportOf, isCanvas, isPdfPage, wordsIn } from "../notes/page";
import { fileBytes, isPdf } from "../notes/files";
import { drawingToText, textToDrawing } from "../notes/convert";
import { parse } from "../notes/draw";
import { childFolders, childPages, pathOf } from "../notes/tree";
import type { Entry, Page } from "../notes/types";
import { activePage, leaves, focusedLeaf, initialWorkspace, parseWorkspace, reduce } from "../notes/workspace";
import { THEMES, setTheme, useTheme } from "../theme";
import { formatBytes } from "../format";
import { Dither, Loading } from "../ui";
import { usePhone } from "../device";
import { Palette, type Command } from "./Palette";
import { Sidebar } from "./Sidebar";
import { Workspace } from "./Workspace";

const LAYOUT_KEY = "prefill-notes-layout"; // open tabs and splits: page ids only
const SIDEBAR_KEY = "prefill-notes-sidebar";
const SIDEBAR_MIN = 240;
const SIDEBAR_MAX = 520;
const SIDEBAR_DEFAULT = 272;
const clampSidebar = (n: number) => Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Math.round(n)));

function loadSidebar(): { width: number; open: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(SIDEBAR_KEY) ?? "null");
    return { width: clampSidebar(Number(v?.width) || SIDEBAR_DEFAULT), open: v?.open !== false };
  } catch {
    return { width: SIDEBAR_DEFAULT, open: true };
  }
}

/** Storage as a segmented pixel bar. */
function StorageBar({ used, limit, segments = 20 }: { used: number; limit: number; segments?: number }) {
  const filled = used <= 0 ? 0 : Math.max(1, Math.round((used / limit) * segments));
  return (
    <div
      role="meter"
      aria-label="Storage used"
      aria-valuemin={0}
      aria-valuemax={limit}
      aria-valuenow={used}
      aria-valuetext={`${formatBytes(used)} of ${formatBytes(limit)}`}
      className="flex gap-[2px]"
    >
      {Array.from({ length: segments }, (_, i) => (
        <span key={i} className={`h-2 flex-1 ${i < filled ? "bg-ink" : "bg-hair"}`} />
      ))}
    </div>
  );
}

const SAVE_LABEL: Record<SaveState["kind"], string> = {
  saved: "Saved. Encrypted in this browser.",
  saving: "Saving…",
  offline: "Offline. Will retry.",
  error: "Couldn't save",
};

/** A status-bar button that is only an icon. */
function Cell({
  icon,
  label,
  onClick,
  strong,
}: {
  icon: IconName;
  label: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  strong?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`grid w-9 place-items-center hover:bg-ink hover:text-paper ${strong ? "bg-ink text-paper" : ""}`}
    >
      <Icon name={icon} />
    </button>
  );
}

/** A quiet status-bar readout: an icon, then its value. */
function Readout({ icon, label, children, className = "" }: { icon: IconName; label: string; children: ReactNode; className?: string }) {
  return (
    <span title={label} className={`flex items-center gap-1.5 px-2.5 text-muted ${className}`}>
      <Icon name={icon} />
      <span>{children}</span>
    </span>
  );
}

export function Shell({
  me,
  onLogout,
  onOpenSecurity,
  onUsage,
}: {
  me: Me;
  onLogout: () => void;
  /** Open the account screen, optionally scrolled to one part of it. */
  onOpenSecurity: (section?: string) => void;
  onUsage: (bytes: number) => void;
}) {
  const notes = useNotes(onUsage);
  const [ws, dispatch] = useReducer(reduce, undefined, () => {
    try {
      return parseWorkspace(localStorage.getItem(LAYOUT_KEY)) ?? initialWorkspace(crypto.randomUUID());
    } catch {
      return initialWorkspace(crypto.randomUUID());
    }
  });
  const [sidebar, setSidebar] = useState(loadSidebar);
  const [library, setLibrary] = useState<LibraryView | null>(null);
  const [undo, setUndo] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const importDest = useRef("");
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(""), 8000);
    return () => clearTimeout(timer);
  }, [undo]);
  const [palette, setPalette] = useState(false);
  const [paletteNew, setPaletteNew] = useState(0);
  const importInput = useRef<HTMLInputElement>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const liveWidth = useRef(sidebar.width);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(ws));
    } catch {
      /* private mode: the layout just isn't kept */
    }
  }, [ws]);
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, JSON.stringify(sidebar));
    } catch {
      /* same */
    }
  }, [sidebar]);
  const theme = useTheme();
  const cm = useContextMenu();
  // Phones show one thing at a time: the page list, or the open page. The system back gesture
  // goes from a page to the list, so the page view is a history entry of its own.
  const phone = usePhone();
  const [phoneView, setPhoneView] = useState<"list" | "page">("list");
  const showPage = () => {
    if (!phone || phoneView === "page") return;
    history.pushState({ prefillView: "page" }, "");
    setPhoneView("page");
  };
  const showList = () => {
    if (history.state?.prefillView === "page") history.back();
    else setPhoneView("list");
  };
  useEffect(() => {
    const onPop = () => setPhoneView("list");
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const { plan } = me;

  const pagesById = useMemo(() => new Map(notes.pages.map((p) => [p.id, p])), [notes.pages]);
  const pageKey = notes.pages
    .map((p) => p.id)
    .sort()
    .join();

  // pages that were deleted (here or on another device) close their tabs
  useEffect(() => {
    if (notes.status === "ready") dispatch({ type: "prune", exists: new Set(pageKey ? pageKey.split(",") : []) });
  }, [pageKey, notes.status]);

  const g0 = focusedLeaf(ws);
  const activeId = activePage(ws);
  const page = (activeId && pagesById.get(activeId)) || null;

  useEffect(() => {
    if (activeId && (!phone || phoneView === "page")) setRecent((prev) => [activeId, ...prev.filter((id) => id !== activeId)].slice(0, 25));
  }, [activeId, phoneView, phone]);
  const open = (id: string) => {
    dispatch({ type: "open", page: id });
    showPage();
  };
  const openSide = (id: string) => (phone ? open(id) : dispatch({ type: "openSide", page: id, id: crypto.randomUUID() }));
  const newPage = () => open(notes.createPage(""));
  const newCanvas = () => open(notes.createCanvas("", "Untitled drawing"));
  const toggleSidebar = () => setSidebar((x) => ({ ...x, open: !x.open }));
  const showInSidebar = (id: string) => {
    setSidebar((s) => ({ ...s, open: true }));
    setReveal({ id, n: Date.now() });
  };
  const logout = () => {
    localStorage.removeItem(LAYOUT_KEY); // don't leave which pages were open behind on a shared computer
    onLogout();
  };

  const exportPage = (p: Entry<Page>) => {
    const x = exportOf(p.data, (b) => notes.images.get(b)?.data.data);
    download(`${fileName(p.data.title)}.${x.ext}`, x.text, x.mime);
  };

  /** The other kind of page, made from this one. A copy: nothing is removed. */
  function convertPage(p: Entry<Page>) {
    const title = p.data.title || "Untitled";
    if (isCanvas(p.data)) {
      const id = notes.createPage(p.data.notebook, `${title.replace(/ \(drawing\)$/, "")} (text)`, "");
      notes.editPage(id, { body: drawingToText(parse(p.data.body), p.id) });
      open(id);
    } else {
      open(notes.createPage(p.data.notebook, `${title.replace(/ \(text\)$/, "")} (drawing)`, textToDrawing(p.data.body), "canvas"));
    }
  }

  /** Open a stored PDF in the reader, making its page the first time. */
  const openPdf = (file: string) => open(notes.pdfPageFor(file, notes.files.get(file)?.data.name ?? "PDF"));

  /** Everything as one markdown file, in tree order. Built in the browser; nothing is uploaded. */
  function exportAll() {
    const out: string[] = [];
    const walk = (parent: string | null, depth: number) => {
      const h = "#".repeat(Math.min(depth + 1, 6));
      for (const f of childFolders(notes.notebooks, parent)) {
        out.push(`${h} ${f.data.name}\n`);
        walk(f.id, depth + 1);
      }
      for (const p of childPages(notes.pages, notes.notebooks, parent))
        out.push(`${h} ${p.data.title || "Untitled"}\n\n${isCanvas(p.data) ? "(drawing)" : isPdfPage(p.data) ? exportOf(p.data).text : p.data.body}\n`);
    };
    walk(null, 0);
    download("prefill Notes export.md", out.join("\n"));
  }

  /** How a "download all files" is going, shown until dismissed. */
  const [fileSave, setFileSave] = useState<{ busy: boolean; note: string } | null>(null);
  async function downloadFiles() {
    if (fileSave?.busy) return;
    const taken = new Set<string>();
    const items = [...notes.files].map(([id, { data: rec }]) => ({
      name: unique(safeName(rec.name), taken),
      date: new Date(rec.created),
      size: rec.size,
      load: () => fileBytes(id, rec),
    }));
    if (!items.length) return setFileSave({ busy: false, note: "There are no files to download." });
    setFileSave({ busy: true, note: "Getting ready…" });
    try {
      const out = await saveAll(items, "prefill Notes files", (done, total) =>
        setFileSave({ busy: true, note: `Downloading file ${Math.min(done + 1, total)} of ${total}. Keep this tab open.` }),
      );
      setFileSave(out.cancelled ? null : { busy: false, note: savedNote(out) });
    } catch {
      setFileSave({ busy: false, note: "Couldn't write the files. Check the space on your disk and try again." });
    }
  }

  /** Pick or drop markdown, text or PDF files: each becomes a page (a PDF opens in the reader). Read here in the browser; the bytes are encrypted before they are saved. */
  async function importFiles(files: FileList | File[] | null, folder = "") {
    if (!files?.length) return;
    let last: string | null = null;
    let skipped = 0;
    for (const f of Array.from(files)) {
      if (isPdf(f)) {
        const id = await notes.createPdfPage(f, folder);
        if (id) last = id;
        else skipped++;
        continue;
      }
      if (!isImportable(f.name) || f.size > MAX_IMPORT_BYTES) {
        skipped++;
        continue;
      }
      const { title, body } = parseImport(f.name, await f.text());
      last = notes.createPage(folder, title, body);
    }
    if (last) open(last);
    if (skipped)
      alert(
        `${skipped} file${skipped === 1 ? " was" : "s were"} skipped. Import takes PDFs up to 100 MB (25 MB where files are kept in records), and .md, .markdown and .txt files up to 5 MB.`,
      );
    if (importInput.current) importInput.current.value = "";
  }

  function removeActive() {
    if (page) setLibrary({ kind: "trash", ids: [page.id], name: page.data.title || "Untitled" });
  }

  const focusSidebar = () => {
    setSidebar((s) => ({ ...s, open: true }));
    setTimeout(() => {
      const t = document.querySelector<HTMLElement>('aside [role="treeitem"][aria-current="page"], aside [role="treeitem"]');
      (t ?? document.querySelector<HTMLElement>("aside button"))?.focus();
    }, 0);
  };
  const focusEditor = () => {
    const g = document.querySelector<HTMLElement>(`section[aria-label^="Editor group"] [data-tab][aria-selected="true"]`);
    const body = g?.closest("section")?.querySelector<HTMLElement>('[role="textbox"], [tabindex="0"]:not([role="tab"])');
    (body ?? g)?.focus();
  };

  // Keyboard. Alt combinations use the physical key (e.code), because on a Mac Alt+W types a symbol.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || e.defaultPrevented) return;
      if (e.code === "KeyK" && e.target instanceof HTMLElement && e.target.isContentEditable) return;
      const g = focusedLeaf(ws);
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && (e.code === "KeyK" || (e.shiftKey && e.code === "KeyP"))) {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (e.key === "F6") {
        // F6 walks the regions: sidebar, editor, status bar
        e.preventDefault();
        const regions = [...document.querySelectorAll<HTMLElement>('aside, section[aria-label^="Editor group"], footer')].filter(
          (r) => r.offsetParent !== null,
        );
        const i = regions.findIndex((r) => r.contains(document.activeElement));
        const next = regions[(i + (e.shiftKey ? -1 : 1) + regions.length) % regions.length];
        const target = next?.matches("aside")
          ? next.querySelector<HTMLElement>('[role="treeitem"], button')
          : next?.matches("footer")
            ? next.querySelector<HTMLElement>("button")
            : next?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
        target?.focus();
        return;
      }
      if (mod && !e.altKey && e.code === "Backslash") {
        if (!g.active) return;
        e.preventDefault();
        dispatch({ type: "split", group: g.id, edge: e.shiftKey ? "bottom" : "right", id: crypto.randomUUID() });
        return;
      }
      if (!e.altKey || mod) return;
      const digit = /^Digit([1-9])$/.exec(e.code);
      const run = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if (digit) run(() => dispatch({ type: "nth", n: Number(digit[1]) - 1 }));
      else if (e.code === "KeyW" && g.active) run(() => dispatch({ type: "close", group: g.id, page: g.active! }));
      else if (e.code === "KeyT" && e.shiftKey) run(() => dispatch({ type: "reopen" }));
      else if (e.code === "KeyP" && g.active) run(() => dispatch({ type: "pin", group: g.id, page: g.active!, pinned: !g.pinned.includes(g.active!) }));
      else if (e.code === "KeyN") run(newPage);
      else if (e.code === "KeyD") run(newCanvas);
      else if (e.code === "KeyB") run(() => setSidebar((s) => ({ ...s, open: !s.open })));
      else if (e.code === "KeyE") run(focusEditor);
      else if (e.code === "KeyF") run(focusSidebar);
      else if (e.code === "BracketLeft") run(() => dispatch({ type: "cycle", delta: -1 }));
      else if (e.code === "BracketRight") run(() => dispatch({ type: "cycle", delta: 1 }));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  /** The settings menu: everything about the account in one place, from a button in the sidebar or the status bar. */
  const openSettings = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    cm.at(r.left, r.top, [
      { label: me.user.email, icon: "user", disabled: true, onSelect: () => {} },
      "sep",
      { label: "Account and security", icon: "shield", onSelect: () => onOpenSecurity() },
      {
        label: "Plan and storage",
        icon: "disk",
        hint: `${formatBytes(plan.storage_used_bytes)} of ${formatBytes(plan.storage_limit_bytes)}`,
        onSelect: () => onOpenSecurity("plan"),
      },
      { label: "Signed-in devices", icon: "lock", onSelect: () => onOpenSecurity("devices") },
      { label: me.user.recovery_key_set ? "Recovery key" : "Make a recovery key", icon: "key", onSelect: () => onOpenSecurity("recovery") },
      "sep",
      ...THEMES.map((t) => ({ label: `Theme: ${t.label}`, icon: "palette" as IconName, checked: t.id === theme, onSelect: () => setTheme(t.id) })),
      "sep",
      { label: "Export everything as markdown", icon: "download", onSelect: exportAll },
      { label: "Download all files", icon: "download", onSelect: () => void downloadFiles() },
      { label: "Log out", icon: "logout", onSelect: logout },
    ]);
  };

  const commands: Command[] = [
    { id: "new-page", label: "New page", icon: "file-plus", hint: "Alt N", run: newPage },
    { id: "new-drawing", label: "New drawing", icon: "canvas", hint: "Alt D", run: newCanvas },
    {
      id: "new-folder",
      label: "New folder",
      icon: "folder-plus",
      run: () => {
        setSidebar((s) => ({ ...s, open: true }));
        setPaletteNew((n) => n + 1);
      },
    },
    { id: "focus-sidebar", label: "Focus the sidebar", icon: "sidebar", hint: "Alt F", run: focusSidebar },
    { id: "focus-editor", label: "Focus the editor", icon: "file", hint: "Alt E", run: focusEditor },
    { id: "sidebar", label: sidebar.open ? "Hide the sidebar" : "Show the sidebar", icon: "sidebar", hint: "Alt B", run: toggleSidebar },
    ...(g0.active
      ? [
          {
            id: "close",
            label: "Close this tab",
            icon: "x" as IconName,
            hint: "Alt W",
            run: () => dispatch({ type: "close", group: g0.id, page: g0.active! }),
          },
          {
            id: "pin",
            label: g0.pinned.includes(g0.active) ? "Unpin this tab" : "Pin this tab",
            icon: "pin" as IconName,
            hint: "Alt P",
            run: () => dispatch({ type: "pin", group: g0.id, page: g0.active!, pinned: !g0.pinned.includes(g0.active!) }),
          },
          {
            id: "split-r",
            label: "Split right",
            icon: "split-right" as IconName,
            hint: "Ctrl \\",
            run: () => dispatch({ type: "split", group: g0.id, edge: "right", id: crypto.randomUUID() }),
          },
          {
            id: "split-d",
            label: "Split down",
            icon: "split-down" as IconName,
            hint: "Ctrl Shift \\",
            run: () => dispatch({ type: "split", group: g0.id, edge: "bottom", id: crypto.randomUUID() }),
          },
        ]
      : []),
    { id: "reopen", label: "Reopen closed tab", icon: "undo" as IconName, hint: "Alt Shift T", run: () => dispatch({ type: "reopen" }) },
    { id: "next", label: "Next tab", icon: "chevron-right", hint: "Alt ]", run: () => dispatch({ type: "cycle", delta: 1 }) },
    { id: "prev", label: "Previous tab", icon: "chevron-right" as IconName, hint: "Alt [", run: () => dispatch({ type: "cycle", delta: -1 }) },
    ...(page
      ? [
          ...(!isCanvas(page.data)&&!isPdfPage(page.data)?[{
            id:"to-doc",label:"Make a document",icon:"file" as IconName,
            run:()=>{void (async()=>{
              const {write}=await import("../suite/storage")
              const id=crypto.randomUUID()
              const links=[...page.data.body.matchAll(/::file\[([0-9a-f-]{36})(?: link)?\]/gi)].map(m=>m[1])
              const body=page.data.body.replace(/::file\[([0-9a-f-]{36})(?: link)?\]/gi,"")+"\n\n[Original note]("+location.origin+"/notes/#"+page.id+")"
              await write({source:"drive",id,version:0,data:{type:"docs",name:page.data.title||"Untitled",body,links:[...new Set(links)],created:Date.now()}})
              const {vault}=await import("../crypto/client")
              const key=await vault.handOver()
              if(key)window.name="prefill-handoff:docs:"+key
              location.assign("/docs/#"+id)
            })().catch(()=>alert("Could not make a document. Check storage and try again."))}
          }]:[]),
          { id: "export", label: "Export this page", icon: "download" as IconName, run: () => exportPage(page) },
          { id: "delete", label: "Move this page to trash", icon: "trash" as IconName, run: () => void removeActive() },
        ]
      : []),
    ...(page && !isPdfPage(page.data)
      ? [
          {
            id: "convert",
            label: isCanvas(page.data) ? "Make a text page from this drawing (copy)" : "Make a drawing from this page (copy)",
            icon: (isCanvas(page.data) ? "file" : "canvas") as IconName,
            run: () => convertPage(page),
          },
        ]
      : []),
    { id: "import", label: "Import PDFs and markdown files…", icon: "archive", run: () => importInput.current?.click() },
    { id: "export-all", label: "Export everything as markdown", icon: "download", run: exportAll },
    { id: "download-files", label: "Download all files", icon: "download", run: () => void downloadFiles() },
    ...THEMES.map((t) => ({ id: `theme-${t.id}`, label: `Theme: ${t.label}`, icon: "palette" as IconName, run: () => setTheme(t.id) })),
    { id: "security", label: "Account, plan and security", icon: "settings", run: () => onOpenSecurity() },
    { id: "logout", label: "Log out", icon: "logout" as IconName, run: logout },
  ];

  // on a phone, opening a page any other way (a link, reopen, the palette) shows it too;
  // the page restored at start-up does not: a phone starts on the list
  const lastActive = useRef(activeId);
  useEffect(() => {
    if (activeId && activeId !== lastActive.current) showPage();
    lastActive.current = activeId;
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // on a phone, a page that closes (or is deleted elsewhere) leaves the list in view
  useEffect(() => {
    if (phone && phoneView === "page" && !activeId) showList();
  }, [phone, phoneView, activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // the installed app's shortcuts: /?new=page and /?new=drawing
  const shortcutDone = useRef(false);
  useEffect(() => {
    if (shortcutDone.current || notes.status !== "ready") return;
    shortcutDone.current = true;
    const want = new URLSearchParams(location.search).get("new");
    const linked = location.hash.slice(1);
    if (linked && pagesById.has(linked)) open(linked);
    if (!want) return;
    history.replaceState(history.state, "", location.pathname);
    if (want === "page") newPage();
    else if (want === "drawing") newCanvas();
  }, [notes.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (notes.status === "loading") return <Loading label="Decrypting your notes" />;
  if (notes.status === "error") {
    return (
      <main className="grid min-h-dvh place-items-center px-4 text-center text-[14.5px]">
        <div>
          <p>{notes.error ?? "Couldn't load your notes."}</p>
          <button onClick={notes.retry} className="mt-3 font-medium underline decoration-hair decoration-2 underline-offset-4 hover:decoration-ink">
            Try again
          </button>
        </div>
      </main>
    );
  }

  const where = page ? pathOf(notes.notebooks, page.data.notebook).map((f) => f.data.name) : [];
  const saving = notes.save.kind === "saving";
  const saveText = notes.save.kind === "error" ? notes.save.message : SAVE_LABEL[notes.save.kind];

  return (
    <div className="enter-fade flex h-dvh flex-col pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
      <div ref={body} style={{ "--sb": `${sidebar.width}px` } as CSSProperties} className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <div
          className={`sidebar-shell relative flex min-h-0 flex-col max-md:flex-1 md:shrink-0 ${sidebar.open ? "md:w-[var(--sb)]" : "md:w-0"} ${phoneView === "page" ? "max-md:hidden" : ""}`}
        >
          <div className="flex min-h-0 flex-1 flex-col md:overflow-hidden">
            <div data-open={sidebar.open || phone} className="sidebar-slide flex min-h-0 flex-1 flex-col md:w-[var(--sb)] md:shrink-0">
              <Sidebar
                library={setLibrary}
                search={() => setPalette(true)}
                onSettings={openSettings}
                onDropFiles={(f, folder) => void importFiles(f, folder ?? "")}
                notes={notes}
                activeId={activeId}
                onOpen={open}
                onOpenSide={openSide}
                onExportPage={exportPage}
                reveal={reveal}
                onCollapse={toggleSidebar}
                newFolder={paletteNew}
              />
            </div>
          </div>
          <div className={`absolute inset-y-0 right-0 z-30 hidden ${sidebar.open ? "md:block" : ""}`}>
            <Sash
              vertical
              label="Resize sidebar"
              value={((sidebar.width - SIDEBAR_MIN) / (SIDEBAR_MAX - SIDEBAR_MIN)) * 100}
              onStart={() => (liveWidth.current = sidebar.width)}
              onMove={(d) => {
                liveWidth.current = clampSidebar(sidebar.width + d);
                body.current?.style.setProperty("--sb", `${liveWidth.current}px`);
              }}
              onEnd={() => setSidebar((s) => ({ ...s, width: liveWidth.current }))}
              onNudge={(d) => setSidebar((s) => ({ ...s, width: clampSidebar(s.width + d) }))}
              onReset={() => setSidebar((s) => ({ ...s, width: SIDEBAR_DEFAULT }))}
            />
          </div>
        </div>
        <main className={`flex min-h-0 min-w-0 flex-1 flex-col ${phoneView === "list" ? "max-md:hidden" : ""}`}>
          <Workspace
            ctx={{
              library: setLibrary,
              search: () => setPalette(true),
              ws,
              dispatch,
              pages: pagesById,
              folders: notes.notebooks,
              onEdit: (id, patch) => notes.editPage(id, patch),
              onNewPage: newPage,
              onNewCanvas: newCanvas,
              files: notes.files,
              saveFile: notes.createFile,
              onOpenPdf: openPdf,
              onImportFiles: (f) => void importFiles(f),
              createPage: (title) => notes.createPage("", title),
              createDrawing: () => notes.createCanvas("", "Untitled drawing"),
              images: notes.images,
              saveImage: notes.createImage,
              onReveal: showInSidebar,
              onExport: exportPage,
              sidebarOpen: sidebar.open,
              onToggleSidebar: toggleSidebar,
              phone,
              onBack: showList,
            }}
          />
        </main>
      </div>

      <input
        ref={importInput}
        type="file"
        multiple
        accept=".pdf,application/pdf,.md,.markdown,.txt,text/markdown,text/plain"
        hidden
        aria-label="Import files"
        onChange={(e) => {
          void importFiles(e.target.files, importDest.current);
          importDest.current = "";
        }}
      />
      {library && (
        <Library
          key={typeof library === "string" ? library : library.kind}
          view={library}
          show={setLibrary}
          notes={notes}
          open={open}
          recent={recent}
          tabs={[...new Set(leaves(ws.root).flatMap((l) => l.tabs))]}
          close={() => setLibrary(null)}
          folder={() => {
            if (phone) showList();
            setSidebar((s) => ({ ...s, open: true }));
            setPaletteNew((n) => n + 1);
          }}
          importFiles={(dest) => {
            importDest.current = dest;
            importInput.current?.click();
          }}
          trashed={setUndo}
        />
      )}
      {undo && notes.trash.some((g) => g.id === undo) && (
        <div
          role="status"
          className="fixed bottom-12 left-1/2 z-40 flex -translate-x-1/2 items-center gap-5 whitespace-nowrap bg-ink px-4 py-3 text-sm text-paper"
        >
          Moved to Trash{" "}
          <button
            className="underline"
            onClick={() => {
              notes.restore(undo);
              setUndo("");
            }}
          >
            Undo
          </button>
        </div>
      )}
      {palette && <Palette pages={notes.pages} folders={notes.notebooks} commands={commands} onOpen={open} onClose={() => setPalette(false)} />}

      <footer className="flex h-[calc(2rem+env(safe-area-inset-bottom))] shrink-0 pb-[env(safe-area-inset-bottom)] items-stretch overflow-hidden border-t border-hair bg-side font-mono text-[12px] whitespace-nowrap [&>*]:shrink-0 [&>.crumb]:shrink">
        <span role="status" aria-live="polite" title={saveText} className="flex w-10 items-center justify-center bg-ink text-paper">
          {saving ? <Dither className="size-4 [--px:2px]" /> : <Icon name={notes.save.kind === "saved" ? "check" : "alert"} />}
          <span className="sr-only">{saveText}</span>
        </span>
        {notes.save.kind === "error" && <span className="flex items-center px-2.5 text-ink">{notes.save.message}</span>}
        {notes.save.kind === "error" && plan.storage_used_bytes >= plan.storage_limit_bytes && (
          <Cell icon="disk" strong label="Out of storage: see plans" onClick={() => onOpenSecurity("plan")} />
        )}

        {page ? (
          <>
            <span
              className="crumb flex min-w-0 max-w-[48ch] items-center max-sm:hidden gap-1.5 px-2.5 text-muted"
              title={[...where, page.data.title || "Untitled"].join(" / ")}
            >
              <Icon name="file" />
              <span className="truncate">
                {where.map((n) => `${n} / `).join("")}
                <span className="text-ink">{page.data.title || "Untitled"}</span>
              </span>
            </span>
            <Readout
              className="max-sm:hidden"
              icon={isCanvas(page.data) ? "canvas" : "lines"}
              label={isCanvas(page.data) ? "Words in the drawing" : isPdfPage(page.data) ? "Words highlighted" : "Words"}
            >
              {wordsIn(page.data).toLocaleString()}
            </Readout>
            <Cell
              icon="download"
              label={
                isCanvas(page.data) ? "Export this drawing as SVG" : isPdfPage(page.data) ? "Export highlights as markdown" : "Export this page as markdown"
              }
              onClick={() => exportPage(page)}
            />
            <Cell icon="trash" label="Move this page to trash" onClick={() => void removeActive()} />
          </>
        ) : (
          <>
            <Readout icon="folder" label="Folders">
              {notes.notebooks.length}
            </Readout>
            <Readout icon="file" label="Pages">
              {notes.pages.length}
            </Readout>
          </>
        )}

        <span className="!shrink min-w-0 flex-1" />

        {!me.user.recovery_key_set && (
          <Cell
            icon="key"
            strong
            label="You have no recovery key. If you forget your password your notes are lost. Make one."
            onClick={() => onOpenSecurity("recovery")}
          />
        )}
        <span className="contents max-sm:hidden">
          <Cell icon="archive" label="Export everything as one markdown file" onClick={exportAll} />
        </span>
        <button
          type="button"
          onClick={() => onOpenSecurity("plan")}
          className={`flex items-center gap-2 px-2.5 hover:bg-hair/60 ${plan.storage_used_bytes / plan.storage_limit_bytes >= 0.9 ? "font-semibold text-ink" : "text-muted"}`}
          title={`${plan.name} plan: ${formatBytes(plan.storage_used_bytes)} of ${formatBytes(plan.storage_limit_bytes)}. Open plan and storage.`}
        >
          <Icon name="disk" />
          <span className="w-16 max-sm:w-10">
            <StorageBar used={plan.storage_used_bytes} limit={plan.storage_limit_bytes} segments={10} />
          </span>
          <span className="hidden text-ink sm:inline">{formatBytes(plan.storage_used_bytes)}</span>
        </button>
        <Cell
          icon="palette"
          label={`Theme: ${THEMES.find((t) => t.id === theme)?.label}`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            cm.at(
              r.left,
              r.top,
              THEMES.map((t) => ({ label: t.label, checked: t.id === theme, onSelect: () => setTheme(t.id) })),
            );
          }}
        />
        <Readout icon="user" label={me.user.email} className="hidden max-w-[28ch] xl:flex">
          <span className="truncate">{me.user.email}</span>
        </Readout>
        <Cell icon="settings" label="Settings" onClick={openSettings} />
        <Cell icon="logout" label="Log out" onClick={logout} />
      </footer>
      {fileSave && (
        <div
          role="status"
          className="fixed right-3 bottom-12 z-40 flex max-w-[360px] items-start gap-3 border border-ink bg-paper px-3 py-2 text-[13px] leading-[1.5]"
        >
          <span>{fileSave.note}</span>
          {!fileSave.busy && (
            <button type="button" aria-label="Dismiss" onClick={() => setFileSave(null)} className="px-1 text-muted hover:bg-ink hover:text-paper">
              <Icon name="x" />
            </button>
          )}
        </div>
      )}
      {cm.menu}
    </div>
  );
}
