import { addDays } from "./dates.ts";

/** Working-day preferences used by Plan my day. All times are minutes from midnight unless noted. */
export type PlanPrefs = {
  /** When the working day starts, e.g. "09:00". */
  workStart: string;
  /** Preferred finishing time, e.g. "17:30". */
  workEnd: string;
  /** When lunch starts, or null for no lunch break. */
  lunch: string | null;
  lunchMin: number;
  /** Short break between tasks. */
  breakMin: number;
};

export const PLAN_DEFAULTS: PlanPrefs = { workStart: "09:00", workEnd: "17:30", lunch: "12:30", lunchMin: 30, breakMin: 10 };

export type PlanTaskInput = { id: string; estimate: number | null; time?: string | null };
export type PlanBlock = { start: number; end: number };

export type PlanSlot = {
  id: string;
  /** The day the task lands on: today, or a later day when the day overflows. */
  day: string;
  start: number;
  end: number;
  /** True when the task was already fixed at a time and was not moved. */
  fixed: boolean;
  /** True when the task no longer fits today and moves to a later day. */
  overflow: boolean;
};

export type PlanResult = {
  slots: PlanSlot[];
  unplaced: string[];
  /** Minutes of work that had to move past today. */
  overflowMinutes: number;
  /** The working window itself runs past midnight (finish time is after 00:00). */
  pastMidnight: boolean;
  /** Tasks that could not even fit on a following day within a week. */
  daysUsed: number;
};

export function parseHM(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h > 24 || min > 59) return null;
  return h * 60 + min;
}

export const toHM = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * Lay out the picked tasks inside the working day.
 *
 * Fixed appointments (tasks with a time) stay where they are and block the time they need.
 * Lunch blocks the middle of the day. Each task keeps its estimate (30 minutes when it has none).
 * Anything that does not fit before the finishing time rolls over to the next day at the start
 * of the working day instead of being scheduled late at night.
 */
export function planDay(today: string, picked: PlanTaskInput[], fixed: PlanBlock[], prefs: PlanPrefs, startOverride?: number): PlanResult {
  const ws = parseHM(prefs.workStart) ?? 9 * 60;
  let we = parseHM(prefs.workEnd) ?? 17 * 60 + 30;
  let pastMidnight = false;
  if (we <= ws) {
    // An end before the start means the window runs past midnight.
    we += 24 * 60;
    pastMidnight = we > 24 * 60;
  }
  const breakMin = Math.max(0, Math.round(prefs.breakMin ?? 0));
  const lunchStart = parseHM(prefs.lunch);
  const lunchMin = Math.max(0, Math.round(prefs.lunchMin ?? 0));
  const lunch: PlanBlock | null = lunchStart !== null && lunchMin > 0 && lunchStart >= ws && lunchStart < Math.min(we, 24 * 60) ? { start: lunchStart, end: Math.min(lunchStart + lunchMin, Math.min(we, 24 * 60)) } : null;

  // Today's free-window end never passes midnight; later work rolls to tomorrow.
  const todayEnd = Math.min(we, 24 * 60);
  const busy = fixed
    .filter((b) => b.end > ws && b.start < todayEnd)
    .map((b) => ({ start: Math.max(ws, b.start), end: Math.min(todayEnd, b.end) }))
    .sort((a, b) => a.start - b.start);
  const todayBlocks = lunch ? [...busy, lunch].sort((a, b) => a.start - b.start) : busy;
  const laterBlocks = lunch ? [lunch] : [];

  const slots: PlanSlot[] = [];
  const unplaced: string[] = [];
  let overflowMinutes = 0;
  let cursorToday = startOverride !== undefined && startOverride > ws ? startOverride : ws;
  // The last overflow day used so far (0 = today only), and where the next task starts on it.
  let overflowDay = 0;
  let cursorLater = ws;

  const fit = (from: number, len: number, dayEnd: number, blocks: PlanBlock[]): PlanBlock | null => {
    let t = from;
    for (let guard = 0; guard < 128; guard++) {
      const end = t + len;
      if (end > dayEnd) return null;
      const hit = blocks.find((b) => t < b.end && end > b.start);
      if (!hit) return { start: t, end };
      t = hit.end;
    }
    return null;
  };

  for (const task of picked) {
    // A task that already has a time stays put (it is part of `fixed`).
    const fixedMin = parseHM(task.time ?? undefined);
    if (fixedMin !== null) {
      const len = Math.max(15, task.estimate ?? 30);
      slots.push({ id: task.id, day: today, start: fixedMin, end: fixedMin + len, fixed: true, overflow: false });
      continue;
    }
    const len = Math.max(15, task.estimate ?? 30);
    const spot = fit(cursorToday, len, todayEnd, todayBlocks);
    if (spot) {
      slots.push({ id: task.id, day: today, start: spot.start, end: spot.end, fixed: false, overflow: false });
      cursorToday = spot.end + breakMin;
      continue;
    }
    // Roll over to tomorrow (and keep going if that day fills too).
    let placed: PlanSlot | null = null;
    if (overflowDay >= 1) {
      const spotLater = fit(cursorLater, len, todayEnd, laterBlocks);
      if (spotLater) {
        placed = { id: task.id, day: addDays(today, overflowDay), start: spotLater.start, end: spotLater.end, fixed: false, overflow: true };
        cursorLater = spotLater.end + breakMin;
      }
    }
    while (!placed && overflowDay < 7) {
      overflowDay += 1;
      const fresh = fit(ws, len, todayEnd, laterBlocks);
      if (fresh) {
        placed = { id: task.id, day: addDays(today, overflowDay), start: fresh.start, end: fresh.end, fixed: false, overflow: true };
        cursorLater = fresh.end + breakMin;
      }
    }
    if (placed) {
      slots.push(placed);
      overflowMinutes += len;
    } else {
      unplaced.push(task.id);
    }
  }
  return { slots, unplaced, overflowMinutes, pastMidnight: pastMidnight || we > 24 * 60, daysUsed: overflowDay };
}
