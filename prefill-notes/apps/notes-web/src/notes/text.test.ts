import assert from "node:assert/strict";
import test from "node:test";
import { fileName, plainText, wordCount } from "./text.ts";

test("plainText drops markdown syntax but keeps the words", () => {
  assert.equal(plainText("# Plan\n\n- [x] first **task**\n- second `code`\n\n> quoted [site](https://a.b)"), "Plan first task second code quoted site");
  assert.equal(plainText("1. one\n2. two\n\n---\n\n```js\nlet a\n```"), "one two let a");
  assert.equal(plainText("price \\* tax"), "price * tax");
});

test("wordCount", () => {
  assert.equal(wordCount(""), 0);
  assert.equal(wordCount("# Hi there\n\n- one"), 3);
});

test("fileName is safe", () => {
  assert.equal(fileName(' a/b:c*"d" '), "a b c d");
  assert.equal(fileName("   "), "Untitled");
});
