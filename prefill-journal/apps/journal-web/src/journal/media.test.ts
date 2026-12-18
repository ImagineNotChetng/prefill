import assert from "node:assert/strict";
import { test } from "node:test";
import { atkinson, fileKind, fileSize, strokePath, touches } from "./media.ts";
import { isContent } from "./types.ts";

test("files are sorted into what can be shown on a page", () => {
  assert.equal(fileKind("image/jpeg"), "image");
  assert.equal(fileKind("video/quicktime"), "video");
  assert.equal(fileKind("audio/x-m4a"), "audio");
  assert.equal(fileKind("", "Tickets.PDF"), "pdf");
  // never drawn inline: these could run script
  assert.equal(fileKind("image/svg+xml"), "other");
  assert.equal(fileKind("text/html"), "other");
});

test("sizes read like people say them", () => {
  assert.equal(fileSize(900), "900 B");
  assert.equal(fileSize(840 * 1024), "840 KB");
  assert.equal(fileSize(3.2 * 1024 * 1024), "3.2 MB");
  assert.equal(fileSize(42 * 1024 * 1024), "42 MB");
});

test("dithering leaves only ink and paper, in about the right amounts", () => {
  const w = 40;
  const h = 40;
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([128, 128, 128, 255], i * 4); // mid grey
  atkinson(px, w, h);
  let ink = 0;
  for (let i = 0; i < w * h; i++) {
    const r = px[i * 4];
    assert.ok(r === 11 || r === 247, `pixel ${i} is ${r}`);
    if (r === 11) ink++;
  }
  // Atkinson keeps highlights a little bright, so mid grey comes out somewhat under half ink.
  assert.ok(ink > w * h * 0.25 && ink < w * h * 0.6, `ink ${ink}`);

  const white = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
  atkinson(white, 2, 1);
  assert.deepEqual([...white], [247, 246, 242, 255, 11, 11, 11, 255]);
});

test("doodle strokes snap to a 2 px grid and scale with the page", () => {
  const s = { w: 2, pts: [0.1, 31, 0.5, 64.6] };
  assert.equal(strokePath(s, 500), "M50 32L250 64");
  assert.equal(strokePath(s, 250), "M26 32L126 64");
  assert.equal(strokePath({ w: 2, pts: [0.2, 10] }, 100), "M20 10h0.01");
});

test("the eraser takes strokes it passes near", () => {
  const s = { w: 2, pts: [0.1, 40, 0.2, 40] };
  assert.equal(touches(s, 500, 52, 45), true);
  assert.equal(touches(s, 500, 75, 40), false);
});

test("pages with prints and doodles open; broken ones don't", () => {
  const page = { type: "page", journal: "j", day: "2026-12-11", body: "", created: 1, updated: 1 };
  const print = { file: "f", style: "instant", stick: "tape", x: 0.2, y: 96, tilt: -2 };
  assert.equal(isContent({ ...page, prints: [print], doodle: [{ w: 2, pts: [0.1, 4] }] }), true);
  assert.equal(isContent({ ...page, prints: [{ ...print, style: "polaroid" }] }), false);
  assert.equal(isContent({ ...page, prints: [{ ...print, x: Number.NaN }] }), false);
  assert.equal(isContent({ ...page, doodle: [{ w: 2, pts: ["1"] }] }), false);
  assert.equal(isContent({ type: "file", name: "a.jpg", mime: "image/jpeg", size: 3, data: "AAAA", created: 1 }), true);
  assert.equal(isContent({ type: "file", name: "a.jpg", mime: "image/jpeg", data: "AAAA", created: 1 }), false);
});
