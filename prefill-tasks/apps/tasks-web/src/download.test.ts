import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { crc32, safeName, saveAll, unique, zipWriter } from "./download.ts";

test("names are safe and never collide", () => {
  assert.equal(safeName("../a/b:c?.pdf"), "a b c .pdf");
  assert.equal(safeName("..."), "file");
  assert.equal(safeName(`${"x".repeat(200)}.jpeg`).length, 100);
  const taken = new Set<string>();
  assert.deepEqual(["a.png", "A.png", "a.png", "x/.env"].map((n) => unique(n, taken)), ["a.png", "A (2).png", "a (3).png", "x/.env"]);
});

test("the zip opens with a real unzip", async () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const zip = zipWriter();
  zip.add("t/one.txt", new TextEncoder().encode("one"));
  zip.add("t/sub/twö.txt", new TextEncoder().encode("two"));
  const path = join(mkdtempSync(join(tmpdir(), "zip-")), "a.zip");
  writeFileSync(path, new Uint8Array(await zip.finish().arrayBuffer()));
  assert.match(execFileSync("unzip", ["-t", path], { encoding: "utf8" }), /No errors/);
  assert.equal(execFileSync("unzip", ["-p", path, "t/one.txt"], { encoding: "utf8" }), "one");
});

test("in a folder, files are written one by one and ones already there are skipped", async () => {
  const files = new Map<string, Uint8Array>([["export/kept", new Uint8Array(3)]]);
  const folder = (at: string): unknown => ({
    getDirectoryHandle: async (n: string) => folder(`${at}${n}/`),
    getFileHandle: async (n: string, o?: { create: boolean }) => {
      if (!o?.create && !files.has(at + n)) throw new Error("not found");
      return {
        getFile: async () => ({ size: files.get(at + n)!.length }),
        createWritable: async () => ({ write: async (d: Uint8Array) => void files.set(at + n, d), close: async () => {} }),
      };
    },
  });
  Object.assign(globalThis, { showDirectoryPicker: async () => folder("") });
  let fetched = 0;
  const out = await saveAll(
    [
      { name: "kept", size: 3, load: async () => (fetched++, new Uint8Array(3)) },
      { name: "files/new", size: 2, load: async () => (fetched++, new Uint8Array(2)) },
      { name: "gone", load: async () => Promise.reject(new Error("404")) },
    ],
    "export",
    () => {},
  );
  assert.deepEqual(out, { cancelled: false, saved: 2, failed: 1, zips: 0 });
  assert.equal(fetched, 1);
  assert.deepEqual([...files.keys()], ["export/kept", "export/files/new"]);
});
