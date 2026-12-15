/**
 * Dates and repeats in words. `parseWhen("fri 6pm", today)` reads a day and a time out of
 * what someone typed; `nextDue` works out when a repeating task comes back.
 */
import { addDays, parseDay, dayKey } from "./dates.ts";
import type { Repeat } from "./types.ts";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const dayIndex = (w: string) =>
  DAYS.findIndex((d) => w.length >= 2 && d.startsWith(w) && (w.length >= 3 || w === "tu" || w === "th" || w === "sa" || w === "su"));
const monthIndex = (w: string) => MONTHS.findIndex((m) => w.length >= 3 && m.startsWith(w));
const pad = (n: number) => String(n).padStart(2, "0");

/** The Monday that starts next week. */
function nextWeekStart(today: string): string {
  const d = parseDay(today);
  return addDays(today, 7 - ((d.getDay() + 6) % 7));
}

/** A weekday (0 = Sunday) in next week. */
function weekDayInNextWeek(today: string, wd: number): string {
  return addDays(nextWeekStart(today), (wd + 6) % 7);
}

export type When = { due: string | null; time: string | null };

/** A time in words: "6pm", "6:30 pm", "18:00", "noon". Null when it isn't one. */
export function parseTime(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, "");
  if (t === "noon" || t === "midday") return "12:00";
  if (t === "midnight") return "00:00";
  const m = /^(\d{1,2})(?::|\.|h)?(\d{2})?(am|pm|a|p)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const suffix = m[3]?.[0];
  if (!suffix && !m[2] && h <= 12) return null; // a bare "6" is a day of the month, not a time
  if (min > 59) return null;
  if (suffix) {
    if (h < 1 || h > 12) return null;
    if (suffix === "p" && h < 12) h += 12;
    if (suffix === "a" && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** The next date with that day and month on or after today. */
function nextDate(month: number, date: number, today: string): string | null {
  const t = parseDay(today);
  for (const year of [t.getFullYear(), t.getFullYear() + 1]) {
    const d = new Date(year, month, date);
    if (d.getMonth() !== month) return null;
    const key = dayKey(d);
    if (key >= today) return key;
  }
  return null;
}

/**
 * Reads a whole phrase as a day and maybe a time. Returns null if any word isn't understood,
 * so "fri 6pm" works but "fri with Sam" doesn't (quick add takes words off the end itself).
 */
export function parseWhen(text: string, today: string): When | null {
  const words = text.trim().toLowerCase().replace(/,/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  let due: string | null = null;
  let time: string | null = null;
  let i = 0;
  const take = (n = 1) => (i += n);
  while (i < words.length) {
    const w = words[i];
    const next = words[i + 1];
    if (w === "at" || w === "on" || w === "by" || w === "before") {
      take();
      continue;
    }
    if (due === null) {
      if (w === "today" || w === "tod" || w === "tonight") {
        due = today;
        if (w === "tonight" && time === null) time = "20:00";
        take();
        continue;
      }
      if (w === "tomorrow" || w === "tmr" || w === "tom" || w === "tmrw") {
        due = addDays(today, 1);
        if (next === "night") {
          if (time === null) time = "20:00";
          take(2);
        } else take();
        continue;
      }
      if (w === "next" && next === "week") {
        // "next week" is the Monday that starts it; "next week friday" (and "next week on
        // friday") is that Friday of next week.
        const on = words[i + 2] === "on" ? i + 3 : i + 2;
        const later = dayIndex(words[on] ?? "");
        if (later >= 0) {
          due = weekDayInNextWeek(today, later);
          take(on - i + 1);
        } else {
          due = nextWeekStart(today);
          take(2);
        }
        continue;
      }
      if (w === "in" && next) {
        // "in 3 days", "in 2 weeks", "in 2w", "in 3d"
        const compact = /^(\d+)(days?|d|weeks?|w)$/.exec(next) ?? /^(\d+)(day|days|week|weeks|d|w)$/.exec(next);
        if (compact) {
          const n = Number(compact[1]) * (compact[2].startsWith("w") ? 7 : 1);
          due = addDays(today, n);
          take(2);
          continue;
        }
        if (/^\d+$/.test(next) && /^(day|days|week|weeks|d|w)$/.test(words[i + 2] ?? "")) {
          const n = Number(next) * (words[i + 2]!.startsWith("w") ? 7 : 1);
          due = addDays(today, n);
          take(3);
          continue;
        }
      }
      const nextDay = w === "next" && next ? dayIndex(next) : -1;
      const thisDay = w === "this" && next ? dayIndex(next) : -1;
      // "friday next week" names that weekday in next week too.
      const trailing = dayIndex(w) >= 0 && next === "next" && words[i + 2] === "week" ? dayIndex(w) : -1;
      const wd = nextDay >= 0 ? nextDay : thisDay >= 0 ? thisDay : trailing >= 0 ? trailing : dayIndex(w);
      if (wd >= 0) {
        if (nextDay >= 0 || trailing >= 0) {
          // "next friday" is that weekday in next week, so on Tuesday "next monday" is the
          // coming Monday rather than a week after it.
          due = weekDayInNextWeek(today, wd);
        } else {
          // "friday" and "this friday" are the coming Friday.
          const diff = (wd - parseDay(today).getDay() + 7) % 7 || 7;
          due = addDays(today, diff);
        }
        take(nextDay >= 0 || thisDay >= 0 ? 2 : trailing >= 0 ? 3 : 1);
        continue;
      }
      // "dec 18", "18 dec", "december 18th"
      const mi = monthIndex(w);
      const num = (s?: string) => (s && /^\d{1,2}(st|nd|rd|th)?$/.test(s) ? parseInt(s, 10) : null);
      if (mi >= 0 && num(next) !== null) {
        due = nextDate(mi, num(next)!, today);
        if (!due) return null;
        take(2);
        continue;
      }
      if (num(w) !== null && next && monthIndex(next) >= 0) {
        due = nextDate(monthIndex(next), num(w)!, today);
        if (!due) return null;
        take(2);
        continue;
      }
      // "2026-12-18", "18/12", "12/18" (day first unless that can't be)
      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(w);
      if (iso) {
        due = w;
        take();
        continue;
      }
      const slash = /^(\d{1,2})\/(\d{1,2})$/.exec(w);
      if (slash) {
        let [a, b] = [Number(slash[1]), Number(slash[2])];
        if (b > 12) [a, b] = [b, a];
        due = nextDate(b - 1, a, today);
        if (!due) return null;
        take();
        continue;
      }
    }
    if (time === null) {
      // "6 pm" as two words
      const joined = next && /^(am|pm|a\.m\.|p\.m\.)$/.test(next) ? parseTime(w + next.replace(/\./g, "")) : null;
      if (joined) {
        time = joined;
        take(2);
        continue;
      }
      const t = parseTime(w);
      if (t) {
        time = t;
        take();
        continue;
      }
    }
    return null;
  }
  if (due === null && time === null) return null;
  // A time alone means today, or tomorrow once that time has passed is the caller's call: keep today.
  return { due: due ?? today, time };
}

function monthlyDate(year: number, month: number, day: number) {
  const last = new Date(year, month + 1, 0).getDate();
  return dayKey(new Date(year, month, Math.min(day, last)));
}

/** First matching occurrence on or after the chosen start. */
export function firstDue(start: string, r: Repeat): string {
  const d = parseDay(start);
  const days = r.weekdays ? [1, 2, 3, 4, 5] : r.days;
  if (days?.length) return addDays(start, Math.min(...days.map((day) => (day - d.getDay() + 7) % 7)));
  if (r.monthDay) return monthlyDate(d.getFullYear(), d.getMonth() + Number(d.getDate() > r.monthDay), r.monthDay);
  return start;
}

export function followingDue(from: string, r: Repeat) {
  const next = nextDue(from, r);
  return r.until && next > r.until ? null : next;
}

/** When a repeating task comes back, counted from its due day (or today when it had none). */
export function nextDue(from: string, r: Repeat): string {
  const d = parseDay(from);
  const n = Math.max(1, Math.floor(r.every));
  if (r.unit === "day") {
    if (r.weekdays) {
      let key = addDays(from, 1);
      while ([0, 6].includes(parseDay(key).getDay())) key = addDays(key, 1);
      return key;
    }
    return addDays(from, n);
  }
  if (r.unit === "week") {
    if (!r.days?.length) return addDays(from, 7 * n);
    const current = (d.getDay() + 6) % 7;
    const offsets = r.days.map((day) => ((day + 6) % 7) - current);
    return addDays(from, Math.min(...offsets.map((delta) => (delta > 0 ? delta : delta + 7 * n))));
  }
  const months = r.unit === "month" ? n : 12 * n;
  return monthlyDate(d.getFullYear(), d.getMonth() + months, r.monthDay ?? d.getDate());
}

const UNIT: Record<Repeat["unit"], string> = { day: "day", week: "week", month: "month", year: "year" };

export function repeatLabel(r: Repeat | null, due: string | null): string {
  if (!r) return "Never";
  if (r.unit === "day" && r.weekdays) return "Weekdays";
  if (r.days?.length) {
    const names = r.days.map((day) => DAYS[day][0].toUpperCase() + DAYS[day].slice(1, 3)).join(", ");
    return r.every === 1 ? names : `Every ${r.every} weeks · ${names}`;
  }
  if (r.every === 1) {
    if (r.unit === "week" && due) return `Weekly on ${DAYS[parseDay(due).getDay()].replace(/^./, (c) => c.toUpperCase())}`;
    return { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" }[r.unit];
  }
  return `Every ${r.every} ${UNIT[r.unit]}s`;
}

export function remindLabel(m: number | null, time: string | null): string {
  if (m === null) return "None";
  if (m === 0) return time ? "At the time" : "At 9 AM";
  if (m < 60) return `${m} min before`;
  if (m < 1440) return `${m / 60} hour${m === 60 ? "" : "s"} before`;
  return `${m / 1440} day${m === 1440 ? "" : "s"} before`;
}

export type RemindOptions = { dateOnlyTime?: string | null; quiet?: { on: boolean; from: string; to: string } };

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * When the reminder fires, in ms. A task with no time is reminded at `dateOnlyTime` (9:00 unless
 * set; null means not at all). A time inside quiet hours waits until they end.
 */
export function remindAt(due: string | null, time: string | null, m: number | null, o: RemindOptions = {}): number | null {
  if (!due || m === null) return null;
  const at = time ?? (o.dateOnlyTime === undefined ? "09:00" : o.dateOnlyTime);
  if (at === null) return null;
  const [h, min] = at.split(":").map(Number);
  const d = parseDay(due);
  d.setHours(h, min, 0, 0);
  const fire = new Date(d.getTime() - m * 60_000);
  const q = o.quiet;
  if (q?.on && q.from !== q.to) {
    const now = fire.getHours() * 60 + fire.getMinutes();
    const from = mins(q.from);
    const to = mins(q.to);
    const inside = from < to ? now >= from && now < to : now >= from || now < to;
    if (inside) {
      const end = new Date(fire);
      end.setHours(Math.floor(to / 60), to % 60, 0, 0);
      if (end <= fire) end.setDate(end.getDate() + 1);
      return end.getTime();
    }
  }
  return fire.getTime();
}
