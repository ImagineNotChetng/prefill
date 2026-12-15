/**
 * Quick add, typed as a sentence: "Water the plants every sat 8am 10m #errand /home !2".
 * Everything is read on the device. Each piece it understands is a token with its place in the
 * text, so the input can highlight it, and so Backspace on one can turn it back into words.
 */

import { firstDue, parseTime, parseWhen } from "./when.ts";
import type { Priority, Repeat } from "./types.ts";

export type TokenKind = "date" | "time" | "repeat" | "estimate" | "tag" | "list" | "priority";
export type Token = { start: number; end: number; kind: TokenKind; text: string };

export type Sentence = {
  title: string;
  tokens: Token[];
  due: string | null;
  time: string | null;
  repeat: Repeat | null;
  estimate: number | null;
  tags: string[];
  /** A list's id, "" for the Inbox, or null when the sentence names none. */
  list: string | null;
  priority: Priority | null;
};

/** A token the person turned back into words, by where it starts and what it says. */
export const tokenKey = (t: { start: number; text: string }) => `${t.start}:${t.text}`;

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
// In a sentence a day needs three letters: "th" or "sa" are too often just words.
const weekday = (w: string) => (w.length >= 3 ? DAYS.findIndex((d) => d.startsWith(w)) : -1);
// Words that parseWhen reads as dates but that are more often names or words in a title.
const NOT_DATES = new Set(["tom", "tod", "at", "on", "by", "in", "next"]);

/** "30m", "2h", "1h30m", "1.5h", "90min". */
export function parseEstimate(w: string): number | null {
  const m = /^(?:(\d+(?:\.\d+)?)(?:h|hr|hrs|hours?))?(?:(\d+)(?:m|min|mins|minutes?))?$/i.exec(w);
  if (!m || (!m[1] && !m[2])) return null;
  const total = Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0));
  return total > 0 && total <= 24 * 60 * 7 ? total : null;
}

/** "!0" to "!3", or "!low", "!medium" and "!high" for 1, 2 and 3. */
function parsePriority(w: string): Priority | null {
  const bang = /^!([0-3])$/.exec(w);
  if (bang) return Number(bang[1]) as Priority;
  return w === "!low" ? 1 : w === "!medium" ? 2 : w === "!high" ? 3 : null;
}

/** "every day", "daily", "every 2 weeks", "every weekday", "every sat", "monthly". */
function parseRepeat(words: string[]): { repeat: Repeat; weekday: number | null; used: number } | null {
  const [a, b] = words;
  const simple: Record<string, Repeat> = {
    daily: { every: 1, unit: "day" },
    weekly: { every: 1, unit: "week" },
    monthly: { every: 1, unit: "month" },
    yearly: { every: 1, unit: "year" },
    annually: { every: 1, unit: "year" },
  };
  if (Object.hasOwn(simple, a)) return { repeat: simple[a], weekday: null, used: 1 };
  if (a !== "every" || !b) return null;
  const UNITS: Record<string, Repeat["unit"]> = {
    day: "day",
    days: "day",
    week: "week",
    weeks: "week",
    month: "month",
    months: "month",
    year: "year",
    years: "year",
  };
  const unit = (w?: string): Repeat["unit"] | null => (w && Object.hasOwn(UNITS, w) ? UNITS[w] : null);
  if (b === "weekday" || b === "weekdays") return { repeat: { every: 1, unit: "day", weekdays: true }, weekday: null, used: 2 };
  const interval = /^\d{1,3}$/.test(b) ? Number(b) : b === "other" ? 2 : 1;
  if (interval < 1) return null;
  let offset = b === "other" || /^\d{1,3}$/.test(b) ? 2 : 1;
  const period = unit(words[offset]);
  if (period) {
    const used = offset + 1;
    const after = used + Number(words[used] === "on");
    if (period === "month") {
      const index = after + Number(words[after] === "the");
      const ordinal = /^([1-9]|[12]\d|3[01])(?:st|nd|rd|th)$/.exec(words[index]);
      if (ordinal) return { repeat: { every: interval, unit: period, monthDay: Number(ordinal[1]) }, weekday: null, used: index + 1 };
    }
    if (period !== "week" || weekday(words[after] ?? "") < 0) return { repeat: { every: interval, unit: period }, weekday: null, used };
    offset = after;
  }
  const wd = weekday(words[offset]?.replace(/s$/, "") ?? "");
  if (wd < 0) return null;
  const days = [wd];
  let used = offset + 1;
  while (used < words.length) {
    const index = used + Number(["and", "&"].includes(words[used]));
    const next = weekday(words[index]?.replace(/s$/, "") ?? "");
    if (next < 0) break;
    if (!days.includes(next)) days.push(next);
    used = index + 1;
  }
  return { repeat: { every: interval, unit: "week", ...(days.length > 1 ? { days } : {}) }, weekday: wd, used };
}

export function parseSentence(
  text: string,
  today: string,
  lists: { id: string; name: string }[],
  ignored: ReadonlySet<string> = new Set(),
  defaultDue: string | null = null,
): Sentence {
  const words: { text: string; lower: string; start: number; end: number }[] = [];
  for (const m of text.matchAll(/\S+/g))
    words.push({ text: m[0], lower: m[0].toLowerCase().replace(/[,.;]+$/, ""), start: m.index!, end: m.index! + m[0].length });

  const out: Sentence = { title: "", tokens: [], due: null, time: null, repeat: null, estimate: null, tags: [], list: null, priority: null };
  let repeatDay: number | null = null;
  const add = (kind: TokenKind, from: number, to: number) => {
    const t: Token = { kind, start: words[from].start, end: words[to].end, text: text.slice(words[from].start, words[to].end) };
    if (ignored.has(tokenKey(t))) return false;
    out.tokens.push(t);
    return true;
  };
  // In "Daily review every Friday", the explicit schedule wins over an adjective.
  const explicitRepeat = words.some((x) => x.lower === "every");
  const named = [{ id: "", name: "inbox" }, ...lists.map((l) => ({ id: l.id, name: l.name.toLowerCase() }))].sort((a, b) => b.name.length - a.name.length);

  for (let i = 0; i < words.length;) {
    const w = words[i].lower;
    // #tag
    const tag = /^#([\p{L}\p{N}][\p{L}\p{N}_-]*)$/u.exec(w);
    if (tag && add("tag", i, i)) {
      if (!out.tags.includes(tag[1])) out.tags.push(tag[1]);
      i++;
      continue;
    }
    // /list, also a name with spaces ("/side projects") or dashes ("/side-projects")
    if (out.list === null && w.startsWith("/") && w.length > 1) {
      const rest = text.slice(words[i].start + 1).toLowerCase();
      const hit = named.find((l) => {
        for (const n of [l.name, l.name.replace(/\s+/g, "-")]) if (rest.startsWith(n) && /^(\s|$)/.test(rest.slice(n.length))) return true;
        return false;
      });
      if (hit) {
        const spans = hit.name.split(/\s+/).length;
        const last = rest.startsWith(hit.name) ? i + spans - 1 : i;
        if (add("list", i, last)) {
          out.list = hit.id;
          i = last + 1;
          continue;
        }
      }
    }
    // !0 to !3, or !low, !medium and !high
    const priority = parsePriority(w);
    if (priority !== null && out.priority === null && add("priority", i, i)) {
      out.priority = priority;
      i++;
      continue;
    }
    // 30m, 2h
    const est = out.estimate === null ? parseEstimate(w) : null;
    if (est !== null && add("estimate", i, i)) {
      out.estimate = est;
      i++;
      continue;
    }
    // every sat, every 2 weeks, daily
    if (out.repeat === null) {
      const ordinal = /^(?:on )?(?:the )?([1-9]|[12]\d|3[01])(?:st|nd|rd|th) of every month$/i;
      const phrase = words.slice(i, i + 6).map((x) => x.lower);
      const end = phrase.indexOf("month");
      const match = end >= 0 && ordinal.exec(phrase.slice(0, end + 1).join(" "));
      if (match) {
        if (add("repeat", i, i + end)) out.repeat = { every: 1, unit: "month", monthDay: Number(match[1]) };
        i += end + 1;
        continue;
      }
      const r = explicitRepeat && w !== "every" ? null : parseRepeat(w === "every" ? words.slice(i).map((x) => x.lower) : [w]);
      if (r && !add("repeat", i, i + r.used - 1)) {
        i += r.used;
        continue;
      }
      if (r) {
        out.repeat = r.repeat;
        repeatDay = r.weekday;
        i += r.used;
        continue;
      }
    }
    // dates and times: the longest run of up to four words that reads as one
    const start = i + Number(w === "starting" && !!out.repeat);
    let took = 0;
    for (let k = Math.min(4, words.length - start); k >= 1 && !took; k--) {
      const run = words.slice(start, start + k).map((x) => x.lower);
      if (k === 1 && NOT_DATES.has(run[0])) continue;
      if (run.some((x) => x.length < 3 && /^[a-z]+$/.test(x) && !["at", "on", "by", "in", "am", "pm"].includes(x))) continue;
      if (run.some((x) => DAYS.some((d) => d.startsWith(x)) && x.length < 3)) continue;
      // a bare number is a word in a title ("buy 12 eggs"), not 12:00
      if (k === 1 && /^\d+$/.test(run[0])) continue;
      if (run.some((x) => /^\d{1,2}$/.test(x) && parseTime(x)) && !run.some((x) => /[a-z]/.test(x))) continue;
      const when = parseWhen(run.join(" "), today);
      if (!when) continue;
      const onlyTime = parseTime(run.join("").replace(/^(at|by)/, "")) !== null;
      if (onlyTime ? out.time !== null : out.due !== null) continue;
      if (!add(onlyTime ? "time" : "date", i, start + k - 1)) {
        took = start - i + k;
        break;
      }
      if (!onlyTime) out.due = when.due;
      if (when.time) out.time = when.time;
      took = start - i + k;
    }
    if (took) {
      i += took;
      continue;
    }
    i++;
  }

  if (out.repeat) {
    const rule = repeatDay !== null && !out.repeat.days ? { ...out.repeat, days: [repeatDay] } : out.repeat;
    out.due = firstDue(out.due ?? defaultDue ?? today, rule);
  }
  if (out.due === null && out.time !== null) out.due = defaultDue ?? today;

  out.tokens.sort((a, b) => a.start - b.start);
  let title = "";
  let at = 0;
  for (const t of out.tokens) {
    title += text.slice(at, t.start);
    at = t.end;
  }
  title += text.slice(at);
  out.title = title.replace(/\s{2,}/g, " ").trim();
  return out;
}
