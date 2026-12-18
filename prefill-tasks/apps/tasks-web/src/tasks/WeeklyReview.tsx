import { TaskDialog } from "./TaskDialog";
import { addDays, dayKey, dueLabel, shortDate, startOfWeek } from "./dates";
import type { Entry, List, Task } from "./types";

/**
 * Weekly review: what was completed this week, what rolled over, and what needs attention.
 * It can hand a ready-made reflection draft to Journal.
 */
export function WeeklyReview({
  tasks,
  today,
  lists,
  onOpenTask,
  onSendDraft,
  onClose,
}: {
  tasks: Entry<Task>[];
  today: string;
  lists: Entry<List>[];
  onOpenTask: (id: string) => void;
  onSendDraft: (text: string) => void;
  onClose: () => void;
}) {
  const monday = startOfWeek(today);
  const nextWeek = addDays(today, 7);
  const listName = (id: string) => (id ? (lists.find((l) => l.id === id)?.data.name ?? "List") : "Inbox");
  const completed = tasks
    .filter((t) => {
      if (t.data.done === null) return false;
      const d = dayKey(new Date(t.data.done));
      return d >= monday && d <= today;
    })
    .sort((a, b) => (a.data.done ?? 0) - (b.data.done ?? 0));
  const rolled = tasks.filter((t) => t.data.done === null && t.data.due !== null && t.data.due < today).sort((a, b) => (a.data.due! < b.data.due! ? -1 : 1));
  const attention = tasks.filter((t) => t.data.done === null && t.data.priority >= 2 && (t.data.due === null || t.data.due <= nextWeek));
  const minutes = completed.reduce((n, t) => n + (t.data.estimate ?? 0), 0);
  const draft = [
    `Weekly reflection — week of ${shortDate(monday)}`,
    "",
    `What I completed (${completed.length})`,
    ...(completed.length ? completed.map((t) => `• ${t.data.title || "Untitled"} — ${listName(t.data.list)}`) : ["• Nothing marked done this week."]),
    "",
    `What rolled over (${rolled.length})`,
    ...(rolled.length ? rolled.map((t) => `• ${t.data.title || "Untitled"} — was due ${dueLabel(t.data.due!, today)}`) : ["• Nothing rolled over."]),
    "",
    `What needs attention (${attention.length})`,
    ...(attention.length
      ? attention.map((t) => `• ${t.data.title || "Untitled"}${t.data.due ? ` — due ${dueLabel(t.data.due, today)}` : ""}${t.data.priority ? ` · priority ${t.data.priority}` : ""}`)
      : ["• Nothing urgent on the list."]),
    "",
    "Notes for myself",
    "What went well this week? What would make next week calmer?",
    "",
  ].join("\n");

  return (
    <TaskDialog label="Weekly review" width="max-w-[620px]" onClose={onClose}>
      <div className="flex items-center justify-between border-b border-hair px-4 py-2.5">
        <div>
          <strong className="text-[15px]">Weekly review</strong>
          <span className="ml-2 font-mono text-[12px] text-muted">
            {shortDate(monday)} – {shortDate(today)}
          </span>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="size-9 text-xl">
          ×
        </button>
      </div>
      <div className="flex flex-col gap-4 px-4 py-4">
        <div className="grid grid-cols-3 gap-2 max-md:gap-1.5">
          <div className="weekly-card p-3">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted">Completed</div>
            <div className="mt-1 text-[24px] leading-none font-semibold">{completed.length}</div>
            {minutes > 0 && <div className="mt-1 font-mono text-[11px] text-muted">{Math.round(minutes / 6) / 10}h estimated</div>}
          </div>
          <div className="weekly-card p-3">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted">Rolled over</div>
            <div className="mt-1 text-[24px] leading-none font-semibold">{rolled.length}</div>
            <div className="mt-1 font-mono text-[11px] text-muted">from earlier days</div>
          </div>
          <div className="weekly-card p-3">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted">Attention</div>
            <div className="mt-1 text-[24px] leading-none font-semibold">{attention.length}</div>
            <div className="mt-1 font-mono text-[11px] text-muted">high priority or due soon</div>
          </div>
        </div>
        <section>
          <h3 className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">Completed this week</h3>
          {completed.length ? (
            <ul className="border border-hair">
              {completed.map((t) => (
                <li key={t.id} className="border-b border-hair last:border-b-0">
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] hover:bg-paper" onClick={() => onOpenTask(t.id)}>
                    <span className="text-muted">✓</span>
                    <span className="min-w-0 flex-1 truncate">{t.data.title || "Untitled"}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted">{shortDate(dayKey(new Date(t.data.done!)))}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13.5px] text-muted">Nothing completed yet this week.</p>
          )}
        </section>
        {rolled.length > 0 && (
          <section>
            <h3 className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">Rolled over</h3>
            <ul className="border border-hair">
              {rolled.map((t) => (
                <li key={t.id} className="border-b border-hair last:border-b-0">
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] hover:bg-paper" onClick={() => onOpenTask(t.id)}>
                    <span className="min-w-0 flex-1 truncate">{t.data.title || "Untitled"}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted">was due {dueLabel(t.data.due!, today)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {attention.length > 0 && (
          <section>
            <h3 className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">Needs attention</h3>
            <ul className="border border-hair">
              {attention.map((t) => (
                <li key={t.id} className="border-b border-hair last:border-b-0">
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] hover:bg-paper" onClick={() => onOpenTask(t.id)}>
                    <span className="min-w-0 flex-1 truncate">{t.data.title || "Untitled"}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted">
                      {t.data.due ? dueLabel(t.data.due, today) : "No date"}
                      {t.data.priority ? ` · P${t.data.priority}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="border border-dashed border-ink p-3">
          <h3 className="mb-1 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">Reflection draft</h3>
          <p className="text-[13px] leading-[1.5] text-muted">A ready-made starting point for today's journal page, built from this week's tasks.</p>
          <textarea readOnly aria-label="Weekly reflection draft" value={draft} rows={5} className="mt-2 w-full resize-y border border-hair bg-paper p-2 font-mono text-[11.5px] leading-[1.5] outline-none" />
        </section>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-hair px-4 py-3">
        <button type="button" className="nbtn" onClick={() => void navigator.clipboard?.writeText(draft).catch(() => {})}>
          Copy draft
        </button>
        <button type="button" className="nbtn solid" onClick={() => onSendDraft(draft)}>
          Send draft to Journal
        </button>
      </div>
    </TaskDialog>
  );
}
