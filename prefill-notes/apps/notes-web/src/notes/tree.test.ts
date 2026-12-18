import assert from "node:assert/strict";
import test from "node:test";
import { trashGroups, canMoveFolder, childFolders, childPages, descendants, pathOf, subtree, type Folder } from "./tree.ts";
import type { Entry, Page } from "./types.ts";

const folder = (id: string, name: string, parent: string | null = null): Folder => ({ id, version: 1, data: { type: "notebook", name, cover: 0, created: 0, parent } });
const page = (id: string, title: string, notebook: string): Entry<Page> => ({ id, version: 1, data: { type: "page", title, notebook, body: "", created: 0, updated: 0 } });

const folders = [folder("a", "Work"), folder("b", "Projects", "a"), folder("c", "Old", "b"), folder("z", "alpha")];
const pages = [page("p1", "Top", ""), page("p2", "In work", "a"), page("p3", "Deep", "c"), page("p4", "Orphan", "gone")];

test("children are sorted and the top level also holds pages with no folder", () => {
  assert.deepEqual(childFolders(folders, null).map((f) => f.id), ["z", "a"]); // alpha, Work
  assert.deepEqual(childFolders(folders, "a").map((f) => f.id), ["b"]);
  assert.deepEqual(childPages(pages, folders, null).map((p) => p.id), ["p4", "p1"]); // Orphan, Top
  assert.deepEqual(childPages(pages, folders, "c").map((p) => p.id), ["p3"]);
});

test("descendants, moves and cycles", () => {
  assert.deepEqual([...descendants(folders, "a")].sort(), ["b", "c"]);
  assert.equal(canMoveFolder(folders, "a", "c"), false); // into its own child
  assert.equal(canMoveFolder(folders, "a", "a"), false);
  assert.equal(canMoveFolder(folders, "c", "z"), true);
  assert.equal(canMoveFolder(folders, "c", null), true);
  // a corrupt cycle does not hang
  const bad = [folder("x", "X", "y"), folder("y", "Y", "x")];
  assert.ok(descendants(bad, "x").size <= 2);
  assert.ok(pathOf(bad, "x").length <= 2);
});

test("pathOf and subtree", () => {
  assert.deepEqual(pathOf(folders, "c").map((f) => f.data.name), ["Work", "Projects", "Old"]);
  assert.deepEqual(pathOf(folders, "nope"), []);
  const s = subtree(folders, pages, "a");
  assert.deepEqual(s.folderIds.sort(), ["a", "b", "c"]);
  assert.deepEqual(s.pageIds.sort(), ["p2", "p3"]);
});

// ── workspace


test("Trash keeps nested records together and separate deletions independent", () => {
  const parent = folder("a", "Work");
  const child = page("p", "Plan", "a");
  const other = page("q", "Plan", "a");
  parent.data.trash = child.data.trash = { group: "first", at: 1, name: "Work" };
  other.data.trash = { group: "second", at: 2, name: "Plan" };
  assert.deepEqual(trashGroups([parent, child, other, ...pages]), [
    { ...other.data.trash, id: "second", ids: ["q"] },
    { ...parent.data.trash, id: "first", ids: ["a", "p"] },
  ].map(({group, ...row}) => row));
});
