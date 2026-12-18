import assert from "node:assert/strict";
import { test } from "node:test";
import { caretAfter, createHistory } from "./history.ts";

const now = (v: string) => () => v;

test("typing undoes a word at a time", () => {
  const h = createHistory();
  let text = "";
  for (const [i, c] of [..."to do"].entries()) h.record("d", { field: "body", before: text, after: (text += c) }, 1000 + i * 100);
  assert.deepEqual(h.undo("d", now("to do")), { field: "body", value: "to " });
  assert.deepEqual(h.undo("d", now("to ")), { field: "body", value: "" });
  assert.equal(h.undo("d", now("")), undefined);
  assert.deepEqual(h.redo("d", now("")), { field: "body", value: "to " });
});

test("each stroke is its own step, and writing again drops redo", () => {
  const h = createHistory();
  const a = { w: 2, pts: [0, 0] };
  h.record("d", { field: "doodle", before: [], after: [a] });
  h.record("d", { field: "doodle", before: [a], after: [a, a] });
  assert.deepEqual(h.undo("d", () => [a, a]), { field: "doodle", value: [a] });
  assert.ok(h.canRedo("d"));
  h.record("d", { field: "body", before: "", after: "x" });
  assert.ok(!h.canRedo("d"));
});

test("a page changed elsewhere is left alone", () => {
  const h = createHistory();
  h.record("d", { field: "body", before: "", after: "mine" });
  assert.equal(h.undo("d", now("theirs")), undefined);
  assert.ok(!h.canUndo("d"));
});

test("the cursor lands after what changed", () => {
  assert.equal(caretAfter("hello world", "hello "), 6);
  assert.equal(caretAfter("ac", "abc"), 2);
});
