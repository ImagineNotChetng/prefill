import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_GROUPS, activePage, findLeaf, initialWorkspace, leaves, parseWorkspace, reduce,
  type Action, type Node, type Workspace,
} from "./workspace.ts";

const run = (w: Workspace, ...as: Action[]) => as.reduce(reduce, w);
const fresh = () => initialWorkspace("g1");
/** A compact picture of the layout: row[g1:a,b*|col[g2:c|g3:d]] */
const show = (n: Node): string =>
  n.kind === "leaf"
    ? `${n.id}:${n.tabs.map((t) => (n.pinned.includes(t) ? "^" : "") + t + (t === n.active ? "*" : "")).join(",")}`
    : `${n.dir}[${n.children.map(show).join("|")}]`;

test("open adds a tab after the active one and focuses it", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "open", page: "b" }, { type: "open", page: "a" });
  assert.equal(show(w.root), "g1:a*,b");
  w = run(w, { type: "activate", group: "g1", page: "a" }, { type: "open", page: "c" });
  assert.equal(show(w.root), "g1:a,c*,b");
});

test("closing picks the neighbour, the last tab empties the group, and reopen brings it back", () => {
  let w = run(fresh(), ...["a", "b", "c"].map((page) => ({ type: "open", page }) as Action));
  w = run(w, { type: "activate", group: "g1", page: "b" }, { type: "close", group: "g1", page: "b" });
  assert.equal(show(w.root), "g1:a,c*");
  w = run(w, { type: "close", group: "g1", page: "c" }, { type: "close", group: "g1", page: "a" });
  assert.equal(show(w.root), "g1:");
  w = run(w, { type: "reopen" });
  assert.equal(activePage(w), "a");
  w = run(w, { type: "reopen" });
  assert.equal(show(w.root), "g1:a,c*");
});

test("pinned tabs stay first and survive the close-many actions", () => {
  let w = run(fresh(), ...["a", "b", "c", "d"].map((page) => ({ type: "open", page }) as Action));
  w = run(w, { type: "pin", group: "g1", page: "c", pinned: true }, { type: "pin", group: "g1", page: "a", pinned: true });
  assert.equal(show(w.root), "g1:^c,^a,b,d*");
  w = run(w, { type: "open", page: "e" });
  assert.equal(show(w.root), "g1:^c,^a,b,d,e*");
  assert.equal(show(run(w, { type: "closeOthers", group: "g1", page: "d" }).root), "g1:^c,^a,d*");
  assert.equal(show(run(w, { type: "closeRight", group: "g1", page: "b" }).root), "g1:^c,^a,b*");
  assert.equal(show(run(w, { type: "closeAll", group: "g1" }).root), "g1:^c,^a*");
  assert.equal(show(run(w, { type: "pin", group: "g1", page: "c", pinned: false }).root), "g1:^a,c,b,d,e*");
});

test("move keeps pinned tabs in front", () => {
  let w = run(fresh(), ...["a", "b", "c"].map((page) => ({ type: "open", page }) as Action));
  w = run(w, { type: "pin", group: "g1", page: "a", pinned: true });
  assert.equal(show(run(w, { type: "move", page: "c", from: "g1", to: "g1", index: 0 }).root), "g1:^a,c*,b");
  assert.equal(show(run(w, { type: "move", page: "a", from: "g1", to: "g1", index: 3 }).root), "g1:^a*,b,c");
});

test("splitting in one direction is flat; the other direction nests", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "split", group: "g1", edge: "right", id: "g2" });
  assert.equal(show(w.root), "row[g1:a*|g2:a*]");
  assert.equal(w.focus, "g2");
  w = run(w, { type: "split", group: "g2", edge: "right", id: "g3" });
  assert.equal(show(w.root), "row[g1:a*|g2:a*|g3:a*]");
  const row = w.root.kind === "split" ? w.root : null;
  assert.deepEqual(row?.sizes.map((s) => +s.toFixed(3)), [0.5, 0.25, 0.25]);
  w = run(w, { type: "split", group: "g2", edge: "bottom", id: "g4" });
  assert.equal(show(w.root), "row[g1:a*|col[g2:a*|g4:a*]|g3:a*]");
  w = run(w, { type: "split", group: "g1", edge: "left", id: "g5" });
  assert.equal(show(w.root).startsWith("row[g5:a*|g1:a*|"), true);
});

test("emptying a group removes it and collapses the split around it", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "split", group: "g1", edge: "bottom", id: "g2" });
  w = run(w, { type: "split", group: "g2", edge: "right", id: "g3" });
  assert.equal(show(w.root), "col[g1:a*|row[g2:a*|g3:a*]]");
  w = run(w, { type: "close", group: "g3", page: "a" });
  assert.equal(show(w.root), "col[g1:a*|g2:a*]");
  assert.equal(w.focus, "g2");
  w = run(w, { type: "close", group: "g2", page: "a" });
  assert.equal(show(w.root), "g1:a*");
  assert.equal(w.focus, "g1");
});

test("moving a tab to an edge splits; the only tab of a group is left alone; the group limit holds", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "open", page: "b" });
  w = run(w, { type: "split", group: "g1", edge: "right", id: "g2", page: "b", from: "g1" });
  assert.equal(show(w.root), "row[g1:a*|g2:b*]");
  assert.equal(show(run(w, { type: "split", group: "g2", edge: "left", id: "g9", page: "b", from: "g2" }).root), show(w.root));
  for (let i = 3; i <= 9; i++) w = run(w, { type: "split", group: "g1", edge: "right", id: `g${i}` });
  assert.equal(leaves(w.root).length, MAX_GROUPS);
});

test("openSide uses the next group, or makes one", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "openSide", page: "b", id: "g2" });
  assert.equal(show(w.root), "row[g1:a*|g2:b*]");
  w = run(w, { type: "focus", group: "g1" }, { type: "openSide", page: "c", id: "g3" });
  assert.equal(show(w.root), "row[g1:a*|g2:b,c*]");
});

test("move between groups; a group left empty goes away", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "open", page: "b" }, { type: "split", group: "g1", edge: "right", id: "g2" });
  w = run(w, { type: "close", group: "g2", page: "b" }); // g2 keeps "a"? it copied the active tab "b"
  assert.equal(show(w.root), "g1:a,b*");
  w = run(w, { type: "split", group: "g1", edge: "right", id: "g2", page: "a" });
  w = run(w, { type: "move", page: "b", from: "g1", to: "g2", index: 0 });
  assert.equal(show(w.root), "row[g1:a*|g2:b*,a]".replace("g1:a*", "g1:a*").replace("g2:b*,a", "g2:b*,a"));
  w = run(w, { type: "move", page: "a", from: "g1", to: "g2" });
  assert.equal(show(w.root), "g2:b,a*");
});

test("resize normalises, and ignores bad input", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "split", group: "g1", edge: "right", id: "g2" });
  const id = w.root.kind === "split" ? w.root.id : "";
  w = run(w, { type: "resize", split: id, sizes: [3, 1] });
  assert.deepEqual(w.root.kind === "split" && w.root.sizes, [0.75, 0.25]);
  const bad = run(w, { type: "resize", split: id, sizes: [1, 0] });
  assert.deepEqual(bad.root.kind === "split" && bad.root.sizes, [0.75, 0.25]);
  w = run(w, { type: "equalize" });
  assert.deepEqual(w.root.kind === "split" && w.root.sizes, [0.5, 0.5]);
});

test("cycle and nth move through the focused group's tabs", () => {
  let w = run(fresh(), ...["a", "b", "c"].map((page) => ({ type: "open", page }) as Action));
  assert.equal(activePage(run(w, { type: "cycle", delta: 1 })), "a");
  assert.equal(activePage(run(w, { type: "cycle", delta: -1 })), "b");
  assert.equal(activePage(run(w, { type: "nth", n: 0 })), "a");
  assert.equal(activePage(run(w, { type: "nth", n: 8 })), "c");
});

test("prune drops tabs for pages that are gone, and does nothing when none are", () => {
  let w = run(fresh(), { type: "open", page: "a" }, { type: "open", page: "b" }, { type: "split", group: "g1", edge: "right", id: "g2", page: "b" });
  const same = run(w, { type: "prune", exists: new Set(["a", "b"]) });
  assert.equal(same, w);
  w = run(w, { type: "prune", exists: new Set(["a"]) });
  assert.equal(show(w.root), "g1:a*");
  assert.equal(findLeaf(w, w.focus)?.id, "g1");
});

test("a saved layout round-trips, and junk is refused", () => {
  const w = run(fresh(), { type: "open", page: "a" }, { type: "pin", group: "g1", page: "a", pinned: true }, { type: "split", group: "g1", edge: "bottom", id: "g2" });
  assert.deepEqual(parseWorkspace(JSON.stringify(w)), w);
  for (const bad of [null, "", "{", "[]", '{"root":{"kind":"leaf"}}', '{"root":{"kind":"split","id":"s","dir":"row","children":[]}}'])
    assert.equal(parseWorkspace(bad), null);
});

test("Single editor merges duplicate tabs and keeps pins and focus", () => {
  const w = run(
    fresh(),
    { type: "open", page: "a" },
    { type: "pin", group: "g1", page: "a", pinned: true },
    { type: "split", group: "g1", edge: "right", id: "g2" },
    { type: "open", page: "b" },
    { type: "single" },
  );
  assert.equal(show(w.root), "g2:^a,b*");
});
