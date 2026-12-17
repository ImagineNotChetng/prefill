import { useMemo, useState } from "react";
import { TaskDialog } from "./TaskDialog";
import { dueLabel, durationLabel, timeLabel } from "./dates";
import type { Entry, List, Task } from "./types";

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const toTime = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const STARTS = Array.from({ length: 30 }, (_, i) => toTime(6 * 60 + i * 30));

/**
 * Plan my day: pick tasks and give them times from a start hour using their estimates.
 * Shows a workload warning when the chosen tasks need more time than the day has.
 */
export function PlanDay({
  tasks,
  lists,
  today,
  dayHours,
  onSchedule,
  onDayHours,
  onClose,
}: {
  tasks: Entry<Task>[];
  lists: Entry<List>[];
  today: string;
  dayHours: number;
  onSchedule: (id: string, due: string, time: string) => void;
  onDayHours: (hours: number) => void;
  onClose: () => void;
}) {
  const listName = (id: string) => (id ? (lists.find((l) => l.id === id)?.data.name ?? "List") : "Inbox");
  const candidates = useMemo(
    () =>
      tasks
        .filter((t) => t.data.done === null && (t.data.due === null || t.data.due <= today))
        .sort((a, b) => {
          const ad = a.data.due ?? "9999";
          const bd = b.data.due ?? "9999";
          if (ad !== bd) return ad < bd ? -1 : 1;
          if (a.data.time && b.data.time && a.data.time !== b.data.time) return a.data.time < b.data.time ? -1 : 1;
          if (a.data.time && !b.data.time) return -1;
          if (!a.data.time && b.data.time) return 1;
          return a.data.order - b.data.order;
        }),
    [tasks, today],
  );
  const [picked, setPicked] = useState<Set<string>>(() => new Set(candidates.filter((t) => t.data.due !== null).map((t) => t.id)));
  const [start, setStart] = useState(() => {
    const now = new Date();
    const next = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30;
    const first = Math.max(6 * 60, Math.min(20 * 60, next));
    return toTime(first);
  });
  const [hours, setHours] = useState(dayHours);

  const startMin = toMin(start);
  const available = Math.round(hours * 60);
  const plan = useMemo(() => {
    let cursor = startMin;
    const out = new Map<string, { start: number; end: number }>();
    let total = 0;
    for (const t of candidates) {
      if (!picked.has(t.id)) continue;
      const len = Math.max(15, t.data.estimate ?? 30);
      out.set(t.id, { start: cursor, end: cursor + len });
      cursor += len;
      total += len;
    }
    return { out, total };
  }, [candidates, picked, startMin]);
  const over = plan.total > available;
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const apply = () => {
    if (!picked.size || over) return;
    for (const [id, slot] of plan.out) onSchedule(id, today, toTime(slot.start));
    if (hours !== dayHours) onDayHours(hours);
    onClose();
  };

  return (
    <TaskDialog label="Plan my day" width="max-w-[560px]" onClose={onClose}>
      <div className="flex items-center justify-between border-b border-hair px-4 py-2.5">
        <strong className="text-[15px]">Plan my day</strong>
        <button type="button" aria-label="Close" onClick={onClose} className="size-9 text-xl">
          ×
        </button>
      </div>
      <div className="flex flex-col gap-3 px-4 py-4">
        <p className="text-[13.5px] leading-[1.5] text-muted">
          Pick the tasks you want to do today. They are placed one after another from the start time, using their estimates (30 minutes when a task has none).
        </p>
        <div className="flex flex-wrap gap-3">
          <label className="flex items-center gap-2 text-[13.5px]">
            Start
            <select className="h-10 border border-hair bg-card px-2 text-sm" value={start} onChange={(e) => setStart(e.target.value)}>
              {STARTS.map((s) => (
                <option key={s} value={s}>
                  {timeLabel(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[13.5px]">
            Day length
            <select className="h-10 border border-hair bg-card px-2 text-sm" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map((h) => (
                <option key={h} value={h}>
                  {h}h
                </option>
              ))}
            </select>
          </label>
          <span className="ml-auto self-center font-mono text-[12px] text-muted">
            {durationLabel(plan.total)} of {durationLabel(available)}
          </span>
        </div>
        {over && (
          <p role="alert" className="border-l-2 border-ink pl-2 text-[13px] leading-[1.45]">
            Workload warning: these tasks need {durationLabel(plan.total)}, but only {durationLabel(available)} is available. Deselect a task or make the day longer.
          </p>
        )}
        <ul className="border border-hair">
          {candidates.length === 0 && <li className="px-3 py-4 text-[13.5px] text-muted">Nothing is due today or overdue. Add a task first.</li>}
          {candidates.map((t) => {
            const on = picked.has(t.id);
            const slot = plan.out.get(t.id);
            const late = t.data.due !== null && t.data.due < today;
            return (
              <li key={t.id} className="border-b border-hair last:border-b-0">
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-paper">
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(t.id)} />
                  <span aria-hidden className={`grid size-[18px] flex-none place-items-center border border-ink ${on ? "bg-[var(--brand)]" : "bg-card"}`}>
                    {on && <Check />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[14px] ${on ? "" : "text-muted"}`}>{t.data.title || "Untitled"}</span>
                    <span className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted">
                      <span>{t.data.due ? (late ? `Overdue · ${dueLabel(t.data.due, today)}` : dueLabel(t.data.due, today)) : "No date"}</span>
                      <span>· {listName(t.data.list)}</span>
                      <span>· {durationLabel(Math.max(15, t.data.estimate ?? 30))}</span>
                    </span>
                  </span>
                  {slot ? (
                    <span className="shrink-0 border border-ink bg-paper px-1.5 py-0.5 font-mono text-[11.5px]">
                      {timeLabel(toTime(slot.start))}–{timeLabel(toTime(slot.end))}
                    </span>
                  ) : (
                    <span className="shrink-0 font-mono text-[11px] text-muted">not planned</span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-hair px-4 py-3">
        <button type="button" className="nbtn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="nbtn solid" disabled={!picked.size || over} onClick={apply}>
          Plan {picked.size ? `${picked.size} ${picked.size === 1 ? "task" : "tasks"}` : "my day"}
        </button>
      </div>
    </TaskDialog>
  );
}

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 8 8" aria-hidden shapeRendering="crispEdges">
      <path d="M1 4h1v1H1zM2 5h1v1H2zM3 4h1v1H3zM4 3h1v1H4zM5 2h1v1H5zM6 1h1v1H6z" fill="#0b0b0b" />
    </svg>
  );
}
