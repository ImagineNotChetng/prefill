import assert from "node:assert/strict";
import { test } from "node:test";
import { isImportable, parseImport } from "./importer.ts";

test("a leading heading becomes the title and leaves the body", () => {
  assert.deepEqual(parseImport("a.md", "# Hello world\n\nSome text\n"), { title: "Hello world", body: "Some text" });
  assert.deepEqual(parseImport("a.md", "﻿# Hi #\r\ntext\r\n"), { title: "Hi", body: "text" });
});

test("no heading: the file name is the title and the text stays whole", () => {
  assert.deepEqual(parseImport("Trip plan.md", "just words\n## later heading"), { title: "Trip plan", body: "just words\n## later heading" });
  assert.deepEqual(parseImport(".md", ""), { title: "Untitled", body: "" });
});

test("a heading that is not first is left in the body", () => {
  assert.equal(parseImport("n.md", "intro\n# Not a title").title, "n");
});

test("only text files are imported", () => {
  assert.ok(isImportable("a.md") && isImportable("B.MARKDOWN") && isImportable("n.txt"));
  assert.ok(!isImportable("a.png") && !isImportable("md"));
});
