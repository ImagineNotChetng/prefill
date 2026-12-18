import type { Stroke } from "./types";

/** One change to a day's page: what was written, or what was drawn. */
export type Change = { field: "body"; before: string; after: string } | { field: "doodle"; before: Stroke[]; after: Stroke[] };

type Stacks = { done: (Change & { at: number })[]; undone: (Change & { at: number })[] };

/** Typing with shorter gaps than this is one step, up to the end of a word. */
const PAUSE = 800;
const DEPTH = 500;

const same = (a: string | Stroke[], b: string | Stroke[]) => (typeof a === "string" ? a === b : JSON.stringify(a) === JSON.stringify(b));

/**
 * Undo and redo for each day's page. It lives only as long as the journal is open, so
 * nothing written is held after it is closed or locked.
 */
export function createHistory() {
  const days = new Map<string, Stacks>();
  const of = (day: string) => {
    let s = days.get(day);
    if (!s) days.set(day, (s = { done: [], undone: [] }));
    return s;
  };

  function step(day: string, from: "done" | "undone", current: (field: Change["field"]) => string | Stroke[]) {
    const s = of(day);
    const c = s[from].pop();
    if (!c) return undefined;
    const [expected, value] = from === "done" ? [c.after, c.before] : [c.before, c.after];
    // Another device changed the page since: putting an old copy back would lose that.
    if (!same(current(c.field), expected)) {
      days.delete(day);
      return undefined;
    }
    s[from === "done" ? "undone" : "done"].push({ ...c, at: 0 });
    return { field: c.field, value } as { field: "body"; value: string } | { field: "doodle"; value: Stroke[] };
  }

  return {
    record(day: string, change: Change, at = Date.now()) {
      const s = of(day);
      s.undone = [];
      const last = s.done.at(-1);
      const typing =
        change.field === "body" &&
        last?.field === "body" &&
        at - last.at < PAUSE &&
        last.after === change.before &&
        Math.abs(change.after.length - change.before.length) === 1 &&
        !/\s$/.test(last.after);
      if (typing) s.done[s.done.length - 1] = { field: "body", before: last.before as string, after: change.after as string, at };
      else s.done.push({ ...change, at });
      if (s.done.length > DEPTH) s.done.shift();
    },
    undo: (day: string, current: (field: Change["field"]) => string | Stroke[]) => step(day, "done", current),
    redo: (day: string, current: (field: Change["field"]) => string | Stroke[]) => step(day, "undone", current),
    canUndo: (day: string) => !!days.get(day)?.done.length,
    canRedo: (day: string) => !!days.get(day)?.undone.length,
  };
}

/** Where the cursor belongs after `from` became `to`: just past the part that changed. */
export function caretAfter(from: string, to: string): number {
  let head = 0;
  while (head < from.length && head < to.length && from[head] === to[head]) head++;
  let tail = 0;
  while (tail < from.length - head && tail < to.length - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  return to.length - tail;
}
