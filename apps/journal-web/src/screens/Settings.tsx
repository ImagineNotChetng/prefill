import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Me } from "../api";
import { fileBytes } from "../journal/files";
import { PEN_LABEL } from "../journal/look";
import type { Journals } from "../journal/store";
import { dayFromName, doodleSvg, importBody, pageMarkdown, printFileName, safeName } from "../journal/transfer";
import { saveAll, savedNote, type Item } from "../download";
import { LOCK_MINUTES, PAGE_COUNTS, PENS, TEXT_SIZES, type Entry, type FileRec, type Page, type Settings as Prefs } from "../journal/types";
import { setTheme, THEMES, useTheme } from "../theme";
import { ToolButton } from "../ui";

/**
 * Journal's own settings, the same on every device, and the way to the shared prefill account
 * (keys, devices, plan) that Notes and Tasks use too.
 */
export function Settings({ me, store, onBack, onAccount }: { me: Me; store: Journals; onBack: () => void; onAccount: (section?: string) => void }) {
  const s = store.settings;
  const set = (patch: Partial<Prefs>) => store.saveSettings(patch);
  const theme = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onBack();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onBack]);

  return (
    <div className="enter-fade mx-auto flex w-full max-w-[700px] flex-col gap-10 px-5 py-8 md:py-10">
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Settings</h1>
          <Section id="account" title="Account and keys" note="Shared with Notes and Tasks">
            <Row label={`Signed in as ${me.user.email}`} hint="One prefill account opens every prefill app. Your password never leaves this device.">
              <ToolButton onClick={() => onAccount()}>Account</ToolButton>
            </Row>
            <Row label="Recovery key" hint="The only way back in if you forget your password. We can't reset it for you.">
              <ToolButton onClick={() => onAccount("recovery")}>Recovery key</ToolButton>
            </Row>
            <Row label="Devices" hint="Where you're signed in.">
              <ToolButton onClick={() => onAccount("devices")}>Manage</ToolButton>
            </Row>
          </Section>

          <Section id="journals" title="Journals">
            <Row label="Open on" hint="What opening a journal shows.">
              <Pick value={s.openOn} options={[["today", "Today's page"], ["ribbon", "Ribbon page"]]} onPick={(openOn) => set({ openOn })} />
            </Row>
            <Row label="Pages in a new journal" hint="A full journal moves to the shelf and the next volume starts.">
              <Pick value={s.pages} options={PAGE_COUNTS.map((n) => [n, n ? String(n) : "Endless"] as const)} onPick={(pages) => set({ pages })} />
            </Row>
            <Row label="Daily prompt" hint="One gentle question at the top of an empty page. New journals start with this; each journal can change it.">
              <Switch on={s.prompts} onChange={(prompts) => set({ prompts })} />
            </Row>
            <Row label="On this day" hint="Show past entries from the same date in the sidebar.">
              <Switch on={s.onThisDay} onChange={(onThisDay) => set({ onThisDay })} />
            </Row>
            <Row label="Week starts on">
              <Pick value={s.weekStart} options={[["monday", "Monday"], ["sunday", "Sunday"]]} onPick={(weekStart) => set({ weekStart })} />
            </Row>
          </Section>

          <Section id="pens" title="Pens and paper">
            <Row label="Default pen" hint="What a fresh page is written with.">
              <Pick value={s.pen} options={PENS.map((p) => [p, PEN_LABEL[p]] as const)} onPick={(pen) => set({ pen })} />
            </Row>
            <Row label="Text size">
              <Pick value={s.textSize} options={TEXT_SIZES.map((t) => [t, t[0].toUpperCase() + t.slice(1)] as const)} onPick={(textSize) => set({ textSize })} />
            </Row>
            <Row label="Photos in colour" hint="Off: prints are dithered black and white. New journals start with this; each journal can change it. The original is always kept.">
              <Switch on={s.colour} onChange={(colour) => set({ colour })} />
            </Row>
          </Section>

          <Section id="look" title="Look and motion">
            <Row label="Animations" hint="Off by itself when your system asks for reduced motion.">
              <Switch on={s.motion} onChange={(motion) => set({ motion })} />
            </Row>
            <Row label="Theme" hint="On this device only.">
              <Pick value={theme} options={THEMES.map((t) => [t.id, t.label] as const)} onPick={setTheme} />
            </Row>
          </Section>

          <Section id="lock" title="Lock">
            <Row label="Lock journals after" hint="Locking closes every journal and clears the keys from memory. Your password opens them again.">
              <Pick value={s.lockAfter} options={LOCK_MINUTES.map((m) => [m, m === 0 ? "Never" : m === 60 ? "1 hour" : `${m} min`] as const)} onPick={(lockAfter) => set({ lockAfter })} />
            </Row>
            <Row label="Hide the page when the window loses focus" hint="Blurs the open page when you switch away, for shared screens.">
              <Switch on={s.hideOnBlur} onChange={(hideOnBlur) => set({ hideOnBlur })} />
            </Row>
          </Section>

          <Section id="plan" title="Plan and storage" note="Shared with Notes and Tasks">
            <Row label={me.plan.name} hint="One plan covers Journal, Notes and Tasks, with one pool of storage.">
              <ToolButton onClick={() => onAccount("plan")}>See plans</ToolButton>
            </Row>
          </Section>

          <Section id="transfer" title="Import and export">
            <ExportAll store={store} />
            <ImportFiles store={store} />
          </Section>
    </div>
  );
}

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`} className="scroll-mt-20" id={id}>
      <h2 id={`${id}-h`} className="mb-1 text-[17px] font-semibold">
        {title} {note && <span className="ml-1 font-mono text-[12px] font-normal text-muted">{note.toLowerCase()}</span>}
      </h2>
      <div className="divide-y divide-hair border-y border-hair">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-[14.5px] font-medium break-words">{label}</p>
        {hint && <p className="mt-0.5 max-w-[440px] text-[13px] leading-[1.45] text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Pick<T extends string | number>({ value, options, onPick }: { value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <div role="group" className="flex flex-wrap gap-1.5">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onPick(v)}
          className={`h-8 border border-ink px-2.5 text-[13px] font-medium ${value === v ? "bg-ink text-paper" : "bg-paper hover:bg-side"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Switch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex h-8 items-center gap-2 border border-ink bg-paper px-1.5 text-[13px] font-medium">
      <span aria-hidden className={`h-4 w-8 border border-ink ${on ? "bg-ink" : "bg-paper"}`}>
        <span className={`block h-full w-3.5 ${on ? "ml-auto bg-paper" : "bg-ink"}`} />
      </span>
      {on ? "On" : "Off"}
    </button>
  );
}

/** Everything, saved by this device: Markdown, one file per day, plus the original files. */
export function ExportAll({ store, journal, day: onlyDay }: { store: Journals; journal?: string; day?: string }) {
  const [state, setState] = useState<{ busy: boolean; note?: string }>({ busy: false });

  async function run() {
    setState({ busy: true, note: "Gathering pages…" });
    const entries: Item[] = [];
    const enc = new TextEncoder();
    const used = new Set<string>();
    const text = (name: string, body: string, date: Date) => entries.push({ name, date, load: async () => enc.encode(body) });
    for (const j of store.journals) {
      if (journal && journal !== j.id) continue;
      let folder = safeName(`${j.data.name}${j.data.volume > 1 ? ` vol ${j.data.volume}` : ""}`);
      while (used.has(folder)) folder += " (2)";
      used.add(folder);
      const byDay = new Map<string, Entry<Page>[]>();
      for (const p of store.pages)
        if (p.data.journal === j.id && (!onlyDay || p.data.day === onlyDay)) byDay.set(p.data.day, [...(byDay.get(p.data.day) ?? []), p]);
      for (const [day, list] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
        const pages = list.sort((a, b) => a.data.created - b.data.created).map((p) => p.data);
        const recs = new Map<string, FileRec>();
        for (const p of pages)
          for (const x of p.prints ?? []) {
            const f = store.files.get(x.file);
            if (f) recs.set(x.file, f.data);
          }
        const date = new Date(pages[0].updated);
        text(`${folder}/${day}.md`, pageMarkdown(pages, recs), date);
        let n = 0;
        for (const p of pages)
          for (const x of p.prints ?? []) {
            const rec = recs.get(x.file);
            if (!rec) continue;
            n++;
            entries.push({ name: `${folder}/${printFileName(day, n, rec)}`, size: rec.size, date: new Date(rec.created), load: () => fileBytes(x.file, rec) });
          }
        pages.forEach((p, i) => {
          if (p.doodle?.length) text(`${folder}/files/${day}-doodle${i ? `-${i + 1}` : ""}.svg`, doodleSvg(p.doodle), date);
        });
      }
    }
    if (!entries.length) return setState({ busy: false, note: "There's nothing to export yet." });
    try {
      const out = await saveAll(entries, `prefill-journal-${new Date().toISOString().slice(0, 10)}`, (done, total) =>
        setState({ busy: true, note: `Saving ${Math.min(done + 1, total)} of ${total}. Keep this tab open.` }),
      );
      setState({ busy: false, note: savedNote(out) });
    } catch {
      setState({ busy: false, note: "Couldn't write the files. Check the space on your disk and try again." });
    }
  }

  return (
    <Row
      label={onlyDay ? "Export entry" : journal ? "Export journal" : "Export everything"}
      hint="Markdown, one file per day, plus the original photos and files, into a folder or as zips. Decrypted on this device."
    >
      <div className="flex flex-col items-start gap-1.5 sm:items-end">
        <ToolButton onClick={run} disabled={state.busy}>
          {state.busy ? "Exporting…" : "Export"}
        </ToolButton>
        {state.note && (
          <span role="status" className="font-mono text-[12px] text-muted">
            {state.note}
          </span>
        )}
      </div>
    </Row>
  );
}

/** Markdown or plain text files with dates in their names become pages in one journal. */
function ImportFiles({ store }: { store: Journals }) {
  const open = store.journals.filter((j) => !j.data.shelved);
  const [into, setInto] = useState(open[0]?.id ?? "");
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function take(files: File[]) {
    if (!into) return;
    let added = 0;
    const skipped: string[] = [];
    for (const f of files) {
      const day = dayFromName(f.name);
      if (!day || f.size > 2 * 1024 * 1024) {
        skipped.push(f.name);
        continue;
      }
      const body = importBody(await f.text());
      if (!body) continue;
      const have = store.pages.find((p) => p.data.journal === into && p.data.day === day);
      const before = have?.data.body.trim() ?? "";
      store.writePage(into, day, { body: before ? `${before}\n\n${body}` : body });
      added++;
    }
    setNote(
      `${added ? `Added ${added} day${added > 1 ? "s" : ""}.` : "Nothing was added."}${skipped.length ? ` Skipped ${skipped.length} without a date in the name: ${skipped.slice(0, 3).join(", ")}${skipped.length > 3 ? "…" : ""}.` : ""}`,
    );
  }

  return (
    <Row label="Import" hint="Markdown or plain text files with dates in their names, like 2026-12-11.md. A day that already has a page gets the text added at the end.">
      <div className="flex flex-col items-start gap-1.5 sm:items-end">
        {open.length ? (
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="import-into">
              Journal to import into
            </label>
            <select id="import-into" value={into} onChange={(e) => setInto(e.target.value)} className="h-8 max-w-[160px] border border-ink bg-paper px-2 text-[13px]">
              {open.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.data.name || "Untitled"}
                  {j.data.volume > 1 ? ` vol ${j.data.volume}` : ""}
                </option>
              ))}
            </select>
            <ToolButton onClick={() => input.current?.click()}>Choose files</ToolButton>
          </div>
        ) : (
          <span className="text-[13px] text-muted">Start a journal first.</span>
        )}
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void take(files);
          }}
        />
        {note && (
          <span role="status" className="max-w-[320px] font-mono text-[12px] text-muted sm:text-right">
            {note}
          </span>
        )}
      </div>
    </Row>
  );
}
