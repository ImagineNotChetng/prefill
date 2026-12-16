import { lazy, Suspense, useEffect, useState, useRef } from "react";
import { AppMenu, AppGlyph } from "../AppMenu";
import { Icon, type IconName } from "../icons";
import { THEMES, setTheme, useTheme, type ThemeId } from "../theme";
import { APP_ID } from "../base";
import { switchApp } from "../handoff";
import { api, ApiError, errorMessage, type Me } from "../api";
import { vault } from "../crypto/client";
import { formatBytes } from "../format";
import { fileKind } from "../notes/files";
import { exportFolder } from "./export";
import { Review } from "./Review";
import { Docs } from "./Docs";
import {
  prefix,
  resume,
  cancelUpload,
  type Link,
  checkUpdates,
  sources,
  catalog,
  write,
  bytes,
  upload,
  download,
  remove,
  isFile,
  type Item,
  type Data,
} from "./storage";
import { burstAt, burstOn } from "../celebrate";
import { local } from "./local";
import { Modal } from "./Modal";
import { ShareDialog } from "./ShareDialog";
import "./suite.css";

const Sheets = lazy(() => import("./Sheets"));
const PdfPreview = lazy(() => import("../screens/PdfPreview"));
const app = APP_ID === "notes" ? "drive" : APP_ID;
const modKey = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "⌘" : "Ctrl";
type Props = {
  me: Me;
  onOpenSecurity: (section?: string) => void;
  onLogout: () => void;
  onUsage: (bytes: number) => void;
};
const message = (e: unknown) =>
  e instanceof ApiError ? errorMessage(e) : e instanceof Error ? e.message : "Please try again.";
function ThemePicker() {
  const theme = useTheme();
  const label = THEMES.find(t => t.id === theme)?.label;
  return (
    <label className="theme-picker" title={`Theme · ${label}`}>
      <Icon name="palette" />
      <span aria-hidden="true">{label}</span>
      <select aria-label="Theme" value={theme} onChange={e => setTheme(e.target.value as ThemeId)}>
        {THEMES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </label>
  );
}

function PromptDialog({
  title,
  initial,
  confirmLabel,
  onDone,
}: {
  title: string;
  initial: string;
  confirmLabel: string;
  onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <Modal close={() => onDone(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onDone(value.trim());
        }}
      >
        <h2>{title}</h2>
        <input
          ref={ref}
          aria-label={title}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onDone(null);
            }
          }}
        />
        <div className="dialog-actions">
          <button type="button" onClick={() => onDone(null)}>
            Cancel
          </button>
          <button type="submit" className="solid" disabled={!value.trim()}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function ConfirmDialog({
  message,
  confirmLabel,
  onDone,
}: {
  message: string;
  confirmLabel: string;
  onDone: (ok: boolean) => void;
}) {
  return (
    <Modal close={() => onDone(false)}>
      <h2>Are you sure?</h2>
      <p>{message}</p>
      <div className="dialog-actions">
        <button type="button" onClick={() => onDone(false)}>
          Cancel
        </button>
        <button type="button" className="solid danger" onClick={() => onDone(true)}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

const SETTINGS_SECTIONS: [string, [string, string][]][] = [
  ["Account", [["account", "Account & security"]]],
  ["App", [["appearance", "Appearance"]]],
];

function SuiteSettings({
  me,
  onBack,
  onOpenSecurity,
  onLogout,
}: {
  me: Me;
  onBack: () => void;
  onOpenSecurity: (section?: string) => void;
  onLogout: () => void;
}) {
  const theme = useTheme();
  const [active, setActive] = useState("account");
  const { plan } = me;
  const row = "flex flex-col gap-2 border-b border-hair px-[18px] py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6";
  const hint = "mt-0.5 block font-mono text-[12px] text-muted";
  const btn = "nbtn h-9 self-start sm:self-auto";
  const nav = SETTINGS_SECTIONS.map(([group, items]) => (
    <div key={group} className="contents">
      <div className="px-3 pb-1 pt-4 font-mono text-[11.5px] text-muted">{group}</div>
      {items.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-current={active === id ? "true" : undefined}
          onClick={() => setActive(id)}
          className="flex h-8 flex-none items-center whitespace-nowrap px-3 text-left text-[13.5px] hover:bg-[color-mix(in_srgb,var(--color-ink)_6%,transparent)] aria-[current]:bg-[color-mix(in_srgb,var(--color-ink)_10%,transparent)] aria-[current]:font-medium aria-[current]:shadow-[inset_3px_0_0_var(--color-ink)]"
        >
          {label}
        </button>
      ))}
    </div>
  ));
  return (
    <div className="suite">
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <header className="flex h-12 flex-none items-center gap-2 border-b border-hair px-2 md:hidden">
          <button type="button" onClick={onBack} className="flex h-11 items-center gap-1.5 px-2 text-[15px]">
            <Icon name="chevron-left" />
            <span>Back</span>
          </button>
          <h1 className="text-[17px] font-semibold">Settings</h1>
        </header>
        <aside className="hidden w-[240px] flex-none flex-col overflow-y-auto border-r border-hair bg-side px-2 pb-6 md:flex">
          <div className="-mx-2 flex h-10 items-center border-b border-hair px-3.5">
            <button type="button" onClick={onBack} className="flex items-center gap-2 text-[13px]">
              <Icon name="chevron-left" /> Back to workspace
            </button>
            <span className="kbd ml-auto">Esc</span>
          </div>
          <nav aria-label="Settings" className="flex flex-col">
            {nav}
          </nav>
        </aside>
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 pb-16 pt-5 md:px-10 md:pt-10">
            <h1 className="hidden text-[26px] font-semibold tracking-tight md:block">Settings</h1>
            <select
              aria-label="Settings section"
              value={active}
              onChange={(e) => setActive(e.target.value)}
              className="h-10 w-full border border-ink bg-card px-2 font-mono text-[13px] text-ink md:hidden"
            >
              {SETTINGS_SECTIONS.map(([group, items]) => (
                <optgroup key={group} label={group}>
                  {items.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {active === "account" && (
              <section aria-labelledby="account-h" className="border border-ink bg-card">
                <h2 id="account-h" className="border-b border-hair px-[18px] py-3.5 text-[15px] font-semibold">
                  Account &amp; security
                </h2>
                <div className={row}>
                  <div>
                    <b className="block text-[14px] font-medium">{me.user.email}</b>
                    <span className={hint}>
                      {plan.name} · {formatBytes(plan.storage_used_bytes)} of {formatBytes(plan.storage_limit_bytes)} used across every prefill app
                    </span>
                  </div>
                  <button type="button" className={btn} onClick={() => onOpenSecurity()}>
                    Account &amp; security
                  </button>
                </div>
                <div className={row}>
                  <div>
                    <b className="block text-[14px] font-medium">Plan and storage</b>
                    <span className={hint}>One plan and one storage pool cover every prefill app.</span>
                  </div>
                  <button type="button" className={btn} onClick={() => onOpenSecurity("plan")}>
                    Plan &amp; storage
                  </button>
                </div>
                <div className={row}>
                  <div>
                    <b className="block text-[14px] font-medium">Signed-in devices</b>
                    <span className={hint}>Where you're logged in, and sign out other devices.</span>
                  </div>
                  <button type="button" className={btn} onClick={() => onOpenSecurity("devices")}>
                    Manage devices
                  </button>
                </div>
                <div className={row}>
                  <div>
                    <b className="block text-[14px] font-medium">Recovery key</b>
                    <span className={hint}>The only way back in if you forget your password.</span>
                  </div>
                  <button type="button" className={btn} onClick={() => onOpenSecurity("recovery")}>
                    {me.user.recovery_key_set ? "Recovery key" : "Make a recovery key"}
                  </button>
                </div>
                <div className={row}>
                  <div>
                    <b className="block text-[14px] font-medium">Sign out on this device</b>
                    <span className={hint}>Clears the unlocked keys from this browser.</span>
                  </div>
                  <button type="button" className={btn} onClick={onLogout}>
                    Sign out
                  </button>
                </div>
              </section>
            )}
            {active === "appearance" && (
              <section aria-labelledby="appearance-h" className="border border-ink bg-card">
                <h2 id="appearance-h" className="border-b border-hair px-[18px] py-3.5 text-[15px] font-semibold">
                  Appearance
                </h2>
                <div className={row}>
                  <div>
                    <b className="block text-[14px] font-medium">Theme</b>
                    <span className={hint}>On this device. Auto follows the system's light or dark setting.</span>
                  </div>
                  <div role="group" aria-label="Theme" className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                    {THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={theme === t.id}
                        onClick={() => setTheme(t.id as ThemeId)}
                        className={`h-9 border border-ink px-3 font-mono text-[12px] ${theme === t.id ? "bg-ink text-paper" : "bg-card hover:bg-paper"}`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
function Media({ item }: { item: Item }) {
  const [url, set] = useState(""),
    [error, fail] = useState(false);
  const { name, mime = "" } = item.data,
    kind = fileKind(mime, name);
  useEffect(() => {
    let active = true,
      href = "";
    if (kind !== "other" && kind !== "pdf")
      bytes(item).then(
        (b) => {
          if (active) set((href = URL.createObjectURL(new Blob([b as BlobPart], { type: mime }))));
        },
        () => fail(true),
      );
    return () => {
      active = false;
      URL.revokeObjectURL(href);
    };
  }, [item.id]);
  if (kind === "pdf")
    return (
      <Suspense fallback="Opening PDF…">
        <PdfPreview
          id={item.id}
          rec={{
            type: "file",
            name,
            mime,
            size: item.data.size ?? 0,
            created: item.data.created,
            data: "",
            fromDrive: item.source,
          }}
          height={400}
        />
      </Suspense>
    );
  if (kind === "other") return null;
  if (!url) return <small>{error ? "Preview unavailable" : "Decrypting…"}</small>;
  if (kind === "image") return <img src={url} alt={name} />;
  if (kind === "audio") return <audio controls src={url} />;
  if (kind === "video") return <video controls src={url} />;
  return null;
}
function glyph(item: Item) {
  const t = item.data.type;
  if (t === "folder") return <AppGlyph id="drive" />;
  if (t === "sheets" || t === "docs") return <AppGlyph id={t} />;
  return <AppGlyph id={item.source} />;
}
export default function Suite(props: Props) {
  const { me, onUsage, onOpenSecurity, onLogout } = props;
  const generation = useRef(0);
  const [refresh, reload] = useState(0),
    cursors = useRef(new Map<(typeof sources)[number], number>());
  const [review, reviewing] = useState(false),
    names = useRef(new Map<string, string>());
  const [items, list] = useState<Item[]>([]),
    [refs, links] = useState(new Map<string, Link[]>());
  const [view, show] = useState("My files"),
    [folder, enter] = useState(""),
    [search, find] = useState(""),
    [sort, order] = useState("Updated");
  const [status, say] = useState("Opening…"),
    [error, fail] = useState(""),
    [selected, pick] = useState(""),
    [move, moving] = useState(false);
  const [active, open] = useState(""),
    [picker, choose] = useState(false),
    [source, filter] = useState(""),
    [menu, toggle] = useState(false),
    [settings, setSettings] = useState(false),
    [sharing, setSharing] = useState("");
  const [uploads, setUploads] = useState<string[]>([]),
    [transferring, busy] = useState(false),
    [uploadPct, setUploadPct] = useState<number | null>(null);
  const report = (text: string, fraction?: number) => {
    say(text);
    setUploadPct(fraction ?? null);
  };
  type DialogRequest =
    | { kind: "prompt"; title: string; initial: string; confirmLabel: string; resolve: (value: string | null) => void }
    | { kind: "confirm"; message: string; confirmLabel: string; resolve: (ok: boolean) => void };
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const ask = (title: string, initial = "", confirmLabel = "Save") =>
    new Promise<string | null>((resolve) => setDialog({ kind: "prompt", title, initial, confirmLabel, resolve }));
  const askConfirm = (message: string, confirmLabel = "Confirm") =>
    new Promise<boolean>((resolve) => setDialog({ kind: "confirm", message, confirmLabel, resolve }));
  const finishDialog = (value: string | boolean | null) => {
    const current = dialog;
    setDialog(null);
    if (!current) return;
    if (current.kind === "prompt") current.resolve(typeof value === "string" ? value : null);
    else current.resolve(!!value);
  };
  useEffect(() => {
    if (status !== "Saved") return;
    const t = setTimeout(() => say(""), 2500);
    return () => clearTimeout(t);
  }, [status]);
  async function checkUploads() {
    setUploads((await local.keys(prefix(me.user.id))).map(String));
  }
  const input = useRef<HTMLInputElement>(null),
    query = useRef<HTMLInputElement>(null),
    docsInsert = useRef<((id: string) => void) | null>(null);
  const pending = useRef<Item | null>(null),
    saving = useRef<Promise<void> | null>(null),
    timer = useRef(0);
  const current = items.find((i) => i.id === active),
    file = items.find((i) => i.id === selected);
  const latest = useRef(current);
  latest.current = current;
  const folderItem = items.find((i) => i.id === folder);
  const used = me.plan.storage_used_bytes,
    limit = me.plan.storage_limit_bytes;
  const key = "prefill-draft-" + me.user.id + "-";
  function replace(item: Item) {
    generation.current++;
    list((old) => [item, ...old.filter((i) => i.id !== item.id)]);
  }
  function act(fn: () => Promise<unknown>) {
    fail("");
    void fn().catch((e) => {
      fail(message(e));
      say("");
    });
  }
  async function usage() {
    const latest = await api.me();
    if (latest) onUsage(latest.plan.storage_used_bytes);
  }
  useEffect(() => {
    let alive = true;
    async function load() {
      const initial = generation.current;
      const results = await Promise.allSettled(sources.map(catalog));
      if (!alive || initial !== generation.current || pending.current) return;
      const all: Item[] = [],
        map = new Map<string, Link[]>();
      results.forEach((r, i) => {
        if (r.status === "rejected") {
          fail("Could not load " + sources[i] + ". " + message(r.reason));
          return;
        }
        cursors.current.set(sources[i], r.value.since);
        all.push(...r.value.items);
        for (const [key, value] of r.value.names) names.current.set(key, value);
        for (const [id, names] of r.value.refs) map.set(id, [...(map.get(id) ?? []), ...names]);
      });
      list(all);
      links(map);
      say("");
      const target = all.find((i) => i.id === location.hash.slice(1));
      if (!refresh && target && !target.data.driveTrash) {
        if (target.data.type === app) act(() => edit(target));
        else pick(target.id);
      }
    }
    act(load);
    void checkUploads().catch(() => {});
    function keys(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        query.current?.focus();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        act(flush);
      }
    }
    function warn(e: BeforeUnloadEvent) {
      if (pending.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    const retry = () => act(flush);
    addEventListener("keydown", keys);
    addEventListener("beforeunload", warn);
    addEventListener("online", retry);
    return () => {
      alive = false;
      removeEventListener("keydown", keys);
      removeEventListener("beforeunload", warn);
      removeEventListener("online", retry);
      clearTimeout(timer.current);
    };
  }, [refresh]);
  useEffect(() => {
    if (active || selected || transferring) return;
    let alive = true;
    const check = async () => {
      if (document.hidden || pending.current) return;
      const changes = await Promise.all(
        [...cursors.current].map(([source, since]) => checkUpdates(source, since).catch(() => false)),
      );
      if (alive && changes.some(Boolean)) {
        reload((n) => n + 1);
        void usage().catch(() => {});
      }
    };
    const interval = setInterval(check, 20000);
    addEventListener("focus", check);
    return () => {
      alive = false;
      clearInterval(interval);
      removeEventListener("focus", check);
    };
  }, [active, selected, transferring]);
  async function edit(item: Item) {
    if (item.data.driveTrash) return;
    const raw = await local.get<string>(key + item.id).catch(() => undefined);
    open(item.id);
    history.replaceState(null, "", "#" + item.id);
    if (raw) {
      const [draft] = await vault.openRecords([{ id: item.id, ciphertext: raw }]);
      const saved = draft as { data: Data; version: number } | null;
      if (saved && (await askConfirm("Recover the unsaved local draft?", "Recover"))) {
        if (saved.version !== item.version) {
          download("unsaved-draft.json", new Blob([JSON.stringify(saved.data)]));
          fail("Another device saved changes. Your draft was exported separately.");
          return;
        }
        change(item, saved.data);
      } else if (saved) await local.remove(key + item.id);
    }
  }
  function change(item: Item, data: Data) {
    const next = { ...item, data: { ...data, updated: Date.now() } };
    pending.current = next;
    replace(next);
    say("Saving…");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => act(flush), 550);
  }
  async function flush(): Promise<void> {
    if (saving.current) {
      await saving.current;
      if (pending.current) return flush();
      return;
    }
    if (!pending.current) return;
    saving.current = (async () => {
      while (pending.current) {
        const item = pending.current;
        const cipher = await vault.sealRecord(item.id, { version: item.version, data: item.data });
        try {
          await local.put(key + item.id, cipher);
        } catch {
          /* Keep the tab open until the remote write succeeds. */
        }
        const result = await write(item);
        if (result.storage_used_bytes != null) onUsage(result.storage_used_bytes);
        else void usage();
        await local.remove(key + item.id).catch(() => {});
        if (pending.current === item) {
          pending.current = null;
          replace({ ...item, version: result.version });
        } else {
          pending.current = { ...pending.current, version: result.version };
          replace(pending.current);
        }
      }
      say("Saved");
      fail("");
    })();
    try {
      await saving.current;
    } finally {
      saving.current = null;
    }
  }
  async function save(item: Item) {
    const result = await write(item);
    if (result.storage_used_bytes != null) onUsage(result.storage_used_bytes);
    else void usage();
    const next = { ...item, version: result.version };
    replace(next);
    return next;
  }
  async function create(type: Data["type"], f?: File) {
    const name =
      f?.name.replace(/\.[^.]+$/, "") ??
      (type === "folder"
        ? (await ask("New folder", "", "Create"))?.trim()
        : type === "docs"
          ? "Untitled document"
          : "Untitled spreadsheet");
    if (!name) return;
    const data: Data = { type, name, created: Date.now(), parent: folder };
    if (type === "docs") data.body = f ? await f.text() : "";
    if (type === "sheets") data.ironcalc = await (await import("./workbook")).importWorkbook(f);
    const item = await save({ id: crypto.randomUUID(), source: "drive", version: 0, data });
    if (type === app) await edit(item);
    else if (type === "docs" || type === "sheets") {
      const key = await vault.handOver();
      if (key) window.name = "prefill-handoff:" + type + ":" + key;
      location.assign("/" + type + "/#" + item.id);
    } else home(folder);
  }
  function home(id = "", v = "My files") {
    show(v);
    enter(id);
    find("");
    filter("");
    toggle(false);
    pick("");
    moving(false);
  }
  function attach(id: string) {
    const target = pending.current ?? latest.current;
    if (!target || target.id !== current?.id) return;
    if (target.data.type === "docs" && docsInsert.current) {
      // The Docs editor inserts an inline attachment node at the cursor; its onUpdate keeps
      // the Drive link list in step with the document body.
      docsInsert.current(id);
      requestAnimationFrame(() => {
        const node = document.querySelector(`.doc-attach-node[data-attachment-id="${id}"]`);
        if (node) {
          const r = node.getBoundingClientRect();
          burstAt(r.left + 30, r.top + 30, { count: 24, distance: 64, size: 5 });
        }
      });
    } else {
      change(target, { ...target.data, links: [...new Set([...(target.data.links ?? []), id])] });
    }
    choose(false);
  }
  async function receive(files: File[]) {
    if (transferring) return;
    busy(true);
    try {
      for (const f of files) {
        say("Reading " + f.name);
        if (!current && app !== "drive") {
          if (f.size > 10 * 1024 * 1024 || !(app === "docs" ? /\.(md|txt)$/i : /\.(csv|xlsx)$/i).test(f.name))
            throw Error("Choose a supported import under 10 MB.");
          await create(app, f);
          say("");
          return;
        }
        const item = await upload(f, folder, me.user.id, report);
        replace(item);
        if (current) attach(item.id);
        await usage();
      }
      say("");
    } finally {
      busy(false);
      setUploadPct(null);
      await checkUploads();
    }
  }
  function usedIn(i: Item): Link[] {
    const links = (refs.get(i.id) ?? []).filter((x) => x.app !== "drive");
    for (const v of items)
      if (v.data.links?.includes(i.id) && (v.data.type === "docs" || v.data.type === "sheets"))
        links.push({ app: v.data.type, name: v.data.name, id: v.id });
    return [...new Map(links.map((link) => [link.app + link.id, link])).values()];
  }
  async function trash(i: Item) {
    if (i.data.type === "folder" && items.some((v) => v.data.parent === i.id))
      throw Error("Move the contents out of this folder first.");
    const names = usedIn(i);
    if (
      !i.data.driveTrash &&
      !(await askConfirm(
        "Move " +
          i.data.name +
          " to Trash everywhere? " +
          (names.length ? "Used in " + names.map((l) => l.name).join(", ") : ""),
        "Move to Trash",
      ))
    )
      return;
    await save({ ...i, data: { ...i.data, driveTrash: i.data.driveTrash ? undefined : Date.now() } });
    pick("");
  }
  function parents(id: string) {
    const chain: Item[] = [];
    while (id && !chain.some((i) => i.id === id)) {
      const i = items.find((v) => v.id === id);
      if (!i) break;
      chain.unshift(i);
      id = i.data.parent ?? "";
    }
    return chain;
  }
  const folders = items.filter((i) => i.data.type === "folder" && !i.data.driveTrash);
  const visible = items
    .filter((i) => {
      const d = i.data;
      if (app !== "drive" && d.type !== app) return false;
      if (!!d.driveTrash !== (view === "Trash")) return false;
      if (!d.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (view === "Attachments")
        return (
          isFile(i) &&
          (i.source !== "drive" || usedIn(i).length > 0) &&
          (!source || i.source === source || usedIn(i).some((v) => v.app === source))
        );
      if (view === "Starred") return d.star;
      return (
        app !== "drive" ||
        search ||
        view !== "My files" ||
        (folders.some((f) => f.id === d.parent) ? d.parent : "") === folder
      );
    })
    .sort((a, b) =>
      sort === "Name"
        ? a.data.name.localeCompare(b.data.name)
        : sort === "Size"
          ? (b.data.size ?? 0) - (a.data.size ?? 0)
          : (b.data.updated ?? b.data.created) - (a.data.updated ?? a.data.created),
    );
  const account = (fn: () => void) =>
    act(async () => {
      await flush();
      fn();
    });
  const close = () => {
    pick("");
    moving(false);
  };
  const trigger = () => input.current?.click();
  if (settings) {
    return (
      <SuiteSettings
        me={me}
        onBack={() => setSettings(false)}
        onOpenSecurity={(section) => account(() => (setSettings(false), onOpenSecurity(section)))}
        onLogout={() => account(onLogout)}
      />
    );
  }
  return (
    <main
      className="suite"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) act(() => receive(Array.from(e.dataTransfer.files)));
      }}
    >
      <input
        hidden
        type="file"
        ref={input}
        multiple={!current && app === "drive"}
        accept={current || app === "drive" ? undefined : app === "docs" ? ".md,.txt" : ".csv,.xlsx"}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          act(() => receive(files));
        }}
      />
      <header className="mast">
        {!current && (
          <button
            type="button"
            className="mobile"
            aria-label={menu ? "Close menu" : "Open menu"}
            aria-expanded={menu}
            onClick={() => toggle(!menu)}
          >
            ☰
          </button>
        )}
        {current && (
          <button
            disabled={transferring}
            onClick={() =>
              account(() => {
                open("");
                history.replaceState(null, "", location.pathname);
                say("");
              })
            }
          >
            ← Back
          </button>
        )}
        <AppMenu beforeSwitch={flush} current={app}>
          <AppGlyph id={app} />
          <span className="hidden sm:inline">prefill</span>
        </AppMenu>
        {current ? (
          <input
            aria-label="Title"
            className="title"
            value={current.data.name}
            onChange={(e) => change(current, { ...current.data, name: e.target.value })}
          />
        ) : (
          <input
            ref={query}
            className="search"
            placeholder={`Search files      ${modKey} K`}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        )}
        <span className="status" aria-live="polite" key={status}>
          {status}
        </span>
        {current && (
          <>
            <button type="button" onClick={() => setSharing(current.id)} title="Share a read-only link">
              Share
            </button>
            <button type="button" onClick={() => choose(true)} title="Attach a file from Drive">
              ＋ <span>Attach</span>
            </button>
          </>
        )}
        <ThemePicker />
        <button
          type="button"
          className="settings-btn"
          aria-label="Settings"
          title="Settings"
          onClick={() => account(() => setSettings(true))}
        >
          <Icon name="settings" />
          <span className="max-sm:hidden">Settings</span>
        </button>
        <button className="logout" onClick={() => account(onLogout)}>
          Sign out
        </button>
      </header>
      {transferring && (
        <div
          className="upload-progress"
          role="progressbar"
          aria-label={status || "Uploading"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={uploadPct == null ? undefined : Math.round(uploadPct * 100)}
        >
          <i style={uploadPct == null ? undefined : { width: Math.max(4, uploadPct * 100) + "%" }} />
        </div>
      )}
      {error && (
        <div role="alert">
          {error} <button onClick={() => (pending.current ? act(flush) : location.reload())}>Retry</button>
          {pending.current && (
            <button
              onClick={() => {
                const draft = pending.current;
                if (draft) download(draft.data.name + ".json", new Blob([JSON.stringify(draft.data)]));
              }}
            >
              Export unsaved draft
            </button>
          )}
          {pending.current && (
            <button
              onClick={() => {
                void (async () => {
                  if (await askConfirm("Discard local edits and load the saved item?", "Discard")) {
                    const draft = pending.current;
                    pending.current = null;
                    clearTimeout(timer.current);
                    if (draft) void local.remove(key + draft.id).then(() => location.reload());
                  }
                })();
              }}
            >
              Discard local edits
            </button>
          )}
        </div>
      )}
      {uploads.map((k) => (
        <div key={k} className="tools">
          Interrupted upload
          <button
            disabled={transferring}
            onClick={() =>
              act(async () => {
                busy(true);
                try {
                  const i = await resume(k, report);
                  replace(i);
                  if (current) attach(i.id);
                  say("");
                  await usage();
                } finally {
                  busy(false);
                  setUploadPct(null);
                  await checkUploads();
                }
              })
            }
          >
            Resume
          </button>
          <button
            disabled={transferring}
            onClick={() =>
              act(async () => {
                await cancelUpload(k);
                await checkUploads();
                await usage();
              })
            }
          >
            Discard
          </button>
        </div>
      ))}
      {used <= limit && used >= limit * 0.8 && (
        <div role="status" className="tools">
          {used === limit ? "Storage full" : Math.floor((used / limit) * 100) + "% of storage used"}{" "}
          <button onClick={() => account(() => onOpenSecurity("plan"))}>Manage storage</button>
        </div>
      )}
      {used > limit && (
        <div role="alert">
          Over the storage limit. Download or remove items before cleanup.{" "}
          <button onClick={() => account(() => onOpenSecurity("plan"))}>View deadline</button>
          <button onClick={() => reviewing(true)}>Review cleanup</button>
        </div>
      )}
      {review && (
        <Modal close={() => reviewing(false)}>
          <Review names={names.current} limit={limit} />
        </Modal>
      )}
      {current ? (
        <>
          {current.data.type !== "docs" && !!current.data.links?.length && (
            <div className="attachments">
              {current.data.links.map((id) => {
                const i = items.find((v) => v.id === id);
                return (
                  <div key={id}>
                    {i && !i.data.driveTrash ? (
                      <>
                        <button onClick={() => pick(id)}>{i.data.name}</button>
                        {fileKind(i.data.mime ?? "") === "image" && <Media item={i} />}
                      </>
                    ) : (
                      "Attachment unavailable"
                    )}
                    <button
                      title="Remove attachment"
                      onClick={() =>
                        change(current, { ...current.data, links: current.data.links?.filter((k) => k !== id) })
                      }
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {current.data.type === "docs" ? (
            <Docs
              key={current.id}
              data={current.data}
              change={(d) => change(current, d)}
              items={items}
              onOpenAttachment={(id) => pick(id)}
              insertRef={docsInsert}
            />
          ) : (
            <Suspense fallback={<p>Opening spreadsheet…</p>}>
              <Sheets
                key={current.id}
                data={current.data}
                change={(ironcalc) => {
                  const item = pending.current ?? latest.current;
                  if (item?.id === current.id) change(item, { ...item.data, tabs: undefined, ironcalc });
                }}
              />
            </Suspense>
          )}
        </>
      ) : (
        <div className="workspace">
          {menu && <button type="button" className="rail-scrim" aria-label="Close menu" onClick={() => toggle(false)} />}
          <aside className={"rail " + (menu ? "expanded" : "")}>
            <button type="button" className="rail-close mobile" aria-label="Close menu" onClick={() => toggle(false)}>
              <Icon name="x" />
              <span>Close</span>
            </button>
            <button className="solid" onClick={() => (app === "drive" ? trigger() : act(() => create(app)))}>
              {app === "drive" ? "↑  Upload files" : app === "docs" ? "＋  New document" : "＋  New spreadsheet"}
            </button>
            {app === "drive" ? (
              <div className="new">
                <button onClick={() => act(() => create("folder"))}>＋ Folder</button>
                <button onClick={() => act(() => create("docs"))}>Doc</button>
                <button onClick={() => act(() => create("sheets"))}>Sheet</button>
              </div>
            ) : (
              <button onClick={trigger}>↑ Import {app === "docs" ? "Markdown" : "CSV or XLSX"}</button>
            )}
            <nav>
              {((app === "drive"
                ? [
                    ["My files", "file"],
                    ["Attachments", "archive"],
                    ["Recent", "undo"],
                    ["Starred", "pin"],
                    ["Trash", "trash"],
                  ]
                : [
                    ["My files", "file"],
                    ["Recent", "undo"],
                    ["Starred", "pin"],
                    ["Trash", "trash"],
                  ]) as [string, IconName][]).map(([v, icon]) => (
                <button key={v} data-on={view === v && !folder} onClick={() => home("", v)}>
                  <Icon name={icon} />
                  {v}
                </button>
              ))}
            </nav>
            {app === "drive" && folders.length > 0 && (
              <div className="folders">
                <small>FOLDERS</small>
                {folders.map((f) => (
                  <button key={f.id} data-on={folder === f.id} onClick={() => home(f.id)}>
                    <Icon name="folder" />
                    {parents(f.id)
                      .map((p) => p.data.name)
                      .join(" / ")}
                  </button>
                ))}
              </div>
            )}
            <button className="quota" onClick={() => onOpenSecurity("plan")}>
              <small>ACCOUNT STORAGE</small>
              <div>
                <i style={{ width: Math.min(100, (100 * used) / limit) + "%" }} />
              </div>
              {formatBytes(used)} of {formatBytes(limit)}
            </button>
            <div className="rail-actions">
              <button onClick={() => account(() => setSettings(true))}>Settings</button>
              <button onClick={() => account(onLogout)}>Sign out</button>
            </div>
          </aside>
          <section className="library">
            <div className="crumb">
              {folder && <button onClick={() => home(folderItem?.data.parent)}>←</button>}
              <h1>{search ? "Search results" : (folderItem?.data.name ?? view)}</h1>
              {view === "Attachments" && (
                <select value={source} onChange={(e) => filter(e.target.value)}>
                  <option value="">All apps</option>
                  {["notes", "journal", "tasks", "docs", "sheets"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
              {app === "drive" && view === "My files" && !search && (
                <button onClick={() => act(() => exportFolder(items, folder, say))}>Export</button>
              )}
              <select aria-label="Sort by" value={sort} onChange={(e) => order(e.target.value)}>
                {["Updated", "Name", "Size"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="listing labels">
              <span>Name</span>
              <span>App</span>
              <span>Size</span>
              <span>Updated</span>
            </div>
            {visible.map((i) => {
              const d = i.data,
                t = d.type;
              const label = (
                <>
                  {glyph(i)}
                  <span>{d.name || "Untitled"}</span>
                </>
              );
              return (
                <div className="listing" key={i.id}>
                  {(t === "docs" || t === "sheets") && !d.driveTrash ? (
                    <a
                      href={"/" + t + "/#" + i.id}
                      onClick={(e) => {
                        if (t === app) {
                          e.preventDefault();
                          act(() => edit(i));
                        } else void switchApp(e, t);
                      }}
                    >
                      {label}
                    </a>
                  ) : (
                    <button onClick={() => (t === "folder" && !d.driveTrash ? home(i.id) : pick(i.id))}>{label}</button>
                  )}
                  <span className="app">{t === "docs" || t === "sheets" ? t : i.source}</span>
                  <span>{d.size ? formatBytes(d.size) : "—"}</span>
                  <span>{new Date(d.updated ?? d.created).toLocaleDateString()}</span>
                  <button
                    type="button"
                    title={d.star ? "Unstar" : "Star"}
                    aria-label={d.star ? `Unstar ${d.name}` : `Star ${d.name}`}
                    aria-pressed={!!d.star}
                    onClick={(e) => {
                      if (!d.star) burstOn(e.currentTarget, { count: 18, distance: 44, size: 4 });
                      act(() => save({ ...i, data: { ...d, star: !d.star } }));
                    }}
                  >
                    {d.star ? "★" : "☆"}
                  </button>
                  <button aria-label={"Manage " + d.name} onClick={() => pick(i.id)}>
                    •••
                  </button>
                </div>
              );
            })}
            {!visible.length && (
              <div className="empty">
                <AppGlyph id={app} size={48} />
                <h2>{search ? "No matching files" : view === "My files" ? "Nothing here yet" : view + " is empty"}</h2>
                {view === "My files" && !search && (
                  <button onClick={() => (app === "drive" ? trigger() : act(() => create(app)))}>
                    {app === "drive"
                      ? "Drop files here or browse"
                      : "Create your first " + (app === "docs" ? "document" : "spreadsheet")}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {picker && (
        <Modal close={() => choose(false)}>
          <h2>Choose from Drive</h2>
          <button className="solid" onClick={trigger}>
            Upload a file
          </button>
          {items
            .filter((i) => isFile(i) && !i.data.driveTrash)
            .map((i) => (
              <button className="choice" key={i.id} onClick={() => attach(i.id)}>
                {i.data.name}
              </button>
            ))}
        </Modal>
      )}
      {file && (
        <Modal close={close}>
          <h2>{file.data.name}</h2>
          <small>
            {file.source} · {formatBytes(file.data.size ?? 0)}
          </small>
          {error && <p role="alert">{error}</p>}
          {isFile(file) && !file.data.driveTrash && <Media item={file} />}
          {!!usedIn(file).length && (
            <p>
              Used in{" "}
              {usedIn(file).map((l) => (
                <a
                  key={l.app + l.id}
                  className="block underline"
                  href={"/" + l.app + "/#" + l.id}
                  onClick={(e) => void switchApp(e, l.app, flush)}
                >
                  {l.app} / {l.name}
                </a>
              ))}
            </p>
          )}
          <div className="dialog-actions">
            {file.data.driveTrash ? (
              <>
                <button type="button" onClick={() => act(() => trash(file))}>
                  Restore
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() =>
                    act(async () => {
                      if (await askConfirm("Permanently delete " + file.data.name + " everywhere? This cannot be undone.", "Delete permanently")) {
                        await remove(file);
                        generation.current++;
                        list((old) => old.filter((i) => i.id !== file.id));
                        close();
                        await usage();
                      }
                    })
                  }
                >
                  Delete permanently
                </button>
              </>
            ) : (
              <>
                {(isFile(file) || file.data.type === "docs" || file.data.type === "sheets") && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = file.id;
                      close();
                      setSharing(id);
                    }}
                  >
                    Share view-only link
                  </button>
                )}
                {file.data.type === "folder" && (
                  <button type="button" onClick={() => act(() => exportFolder(items, file.id, say))}>
                    Export folder
                  </button>
                )}
                {isFile(file) && /\.(md|txt|csv|xlsx)$/i.test(file.data.name) && (
                  <button
                    type="button"
                    onClick={() =>
                      act(async () => {
                        const data = await bytes(file);
                        if (data.length > 10 * 1024 * 1024) throw Error("Import limit is 10 MB.");
                        await create(
                          /\.(csv|xlsx)$/i.test(file.data.name) ? "sheets" : "docs",
                          new File([data as BlobPart], file.data.name),
                        );
                      })
                    }
                  >
                    Open as a copy in {/\.(csv|xlsx)$/i.test(file.data.name) ? "Sheets" : "Docs"}
                  </button>
                )}
                {isFile(file) && (
                  <button
                    type="button"
                    onClick={() => act(async () => download(file.data.name, new Blob([(await bytes(file)) as BlobPart])))}
                  >
                    Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void (async () => {
                      const name = (await ask("Rename", file.data.name, "Rename"))?.trim();
                      if (name) act(() => save({ ...file, data: { ...file.data, name } }));
                    })();
                  }}
                >
                  Rename
                </button>
                <button type="button" onClick={() => moving(!move)}>
                  Move
                </button>
                {used > limit && (
                  <button
                    type="button"
                    className="danger"
                    onClick={() =>
                      act(async () => {
                        if (
                          await askConfirm(
                            "Permanently delete " + file.data.name + " to free space? This cannot be undone.",
                            "Delete permanently",
                          )
                        ) {
                          await remove(file);
                          generation.current++;
                          list((old) => old.filter((i) => i.id !== file.id));
                          close();
                          await usage();
                        }
                      })
                    }
                  >
                    Delete permanently
                  </button>
                )}
                <button type="button" className="danger" onClick={() => act(() => trash(file))}>
                  {isFile(file) ? "Delete everywhere" : "Move to Trash"}
                </button>
                {move &&
                  ["", ...folders.map((f) => f.id)]
                    .filter((id) => !parents(id).some((i) => i.id === file.id))
                    .map((id) => (
                      <button
                        type="button"
                        key={id}
                        className="choice"
                        onClick={() =>
                          act(async () => {
                            await save({ ...file, data: { ...file.data, parent: id } });
                            close();
                          })
                        }
                      >
                        My files /{" "}
                        {parents(id)
                          .map((i) => i.data.name)
                          .join(" / ")}
                      </button>
                    ))}
              </>
            )}
          </div>
        </Modal>
      )}
      {dialog?.kind === "prompt" && (
        <PromptDialog title={dialog.title} initial={dialog.initial} confirmLabel={dialog.confirmLabel} onDone={finishDialog} />
      )}
      {dialog?.kind === "confirm" && (
        <ConfirmDialog message={dialog.message} confirmLabel={dialog.confirmLabel} onDone={finishDialog} />
      )}
      {(() => {
        const shared = items.find((i) => i.id === sharing);
        return shared ? <ShareDialog item={shared} me={me} items={items} onClose={() => setSharing("")} /> : null;
      })()}
    </main>
  );
}
