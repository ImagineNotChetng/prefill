// Plan my day scheduling rules, run with Node's test runner: `pnpm --filter @prefill/tasks-web test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHM, planDay, toHM, type PlanPrefs, type PlanTaskInput } from "./plan.ts";

const DAY = "2026-12-17";
const prefs: PlanPrefs = { workStart: "09:00", workEnd: "17:30", lunch: "12:30", lunchMin: 30, breakMin: 10 };
const task = (id: string, estimate: number | null, time?: string | null): PlanTaskInput => ({ id, estimate, time });
const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

test("plan: tasks run in order and skip lunch", () => {
  const out = planDay(DAY, [task("a", 60), task("b", 120), task("c", 90)], [], prefs);
  assert.deepEqual(
    out.slots.map((s) => [s.id, s.day, hm(s.start), hm(s.end), s.overflow]),
    [
      ["a", DAY, "09:00", "10:00", false],
      ["b", DAY, "10:10", "12:10", false],
      ["c", DAY, "13:00", "14:30", false],
    ],
  );
  assert.equal(out.overflowMinutes, 0);
  assert.equal(out.pastMidnight, false);
});

test("plan: fixed appointments block the day and keep their own slot", () => {
  const out = planDay(DAY, [task("a", 60), task("meet", 45, "09:30")], [{ start: 9 * 60 + 30, end: 10 * 60 + 15 }], prefs);
  assert.deepEqual(
    out.slots.map((s) => [s.id, hm(s.start), hm(s.end), s.fixed]),
    [
      ["a", "10:15", "11:15", false],
      ["meet", "09:30", "10:15", true],
    ],
  );
});

test("plan: overflow rolls to tomorrow instead of running past midnight", () => {
  const tight: PlanPrefs = { workStart: "09:00", workEnd: "13:00", lunch: null, lunchMin: 0, breakMin: 0 };
  const out = planDay(DAY, [task("a", 60), task("b", 60), task("c", 60), task("d", 60), task("e", 60)], [], tight);
  assert.deepEqual(
    out.slots.map((s) => [s.id, s.day, hm(s.start), hm(s.end), s.overflow]),
    [
      ["a", DAY, "09:00", "10:00", false],
      ["b", DAY, "10:00", "11:00", false],
      ["c", DAY, "11:00", "12:00", false],
      ["d", DAY, "12:00", "13:00", false],
      ["e", "2026-12-18", "09:00", "10:00", true],
    ],
  );
  assert.equal(out.overflowMinutes, 60);
  assert.equal(out.daysUsed, 1);
  assert.equal(out.unplaced.length, 0);
  assert.ok(out.slots.every((s) => s.end <= 24 * 60), "no task is scheduled past midnight");
});

test("plan: a late start moves work to tomorrow rather than a late night", () => {
  const out = planDay(DAY, [task("a", 60), task("b", 30)], [], prefs, 20 * 60);
  assert.deepEqual(
    out.slots.map((s) => [s.id, s.day, hm(s.start), hm(s.end)]),
    [
      ["a", "2026-12-18", "09:00", "10:00"],
      ["b", "2026-12-18", "10:10", "10:40"],
    ],
  );
  assert.equal(out.overflowMinutes, 90);
});

test("plan: a window that crosses midnight is flagged", () => {
  const late: PlanPrefs = { ...prefs, workStart: "22:00", workEnd: "01:30", lunch: null };
  const out = planDay(DAY, [task("a", 60), task("b", 60)], [], late);
  assert.equal(out.pastMidnight, true);
  assert.deepEqual(
    out.slots.map((s) => [s.id, s.day, hm(s.start), hm(s.end)]),
    [
      ["a", DAY, "22:00", "23:00"],
      ["b", "2026-12-18", "22:00", "23:00"],
    ],
  );
});

test("plan: helpers parse and format times", () => {
  assert.equal(parseHM("09:30"), 570);
  assert.equal(parseHM("24:00"), 1440);
  assert.equal(parseHM("nope"), null);
  assert.equal(toHM(570), "09:30");
});
