import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docxBlob } from "./docx.ts";

test("DOCX download is a valid Word archive with formatting, lists, tables and links", async () => {
  const doc = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Launch plan" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Ship " },
          { type: "text", text: "carefully", marks: [{ type: "bold" }] },
          { type: "text", text: " with " },
          { type: "text", text: "docs", marks: [{ type: "link", attrs: { href: "https://example.com/?a=1&b=2" } }] },
          { type: "text", text: " & peace <of mind>." },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "First item" }] },
              {
                type: "orderedList",
                content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Nested item" }] }] }],
              },
            ],
          },
        ],
      },
      { type: "codeBlock", content: [{ type: "text", text: "line one\nline two" }] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Channel" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Budget" }] }] },
            ],
          },
          {
            type: "tableRow",
            content: [
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Content" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1200" }] }] },
            ],
          },
        ],
      },
    ],
  };
  const blob = docxBlob("Q1 launch brief", doc);
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const path = join(mkdtempSync(join(tmpdir(), "docx-")), "a.docx");
  writeFileSync(path, new Uint8Array(await blob.arrayBuffer()));
  assert.match(execFileSync("unzip", ["-t", path], { encoding: "utf8" }), /No errors/);
  const xml = execFileSync("unzip", ["-p", path, "word/document.xml"], { encoding: "utf8" });
  assert.match(xml, /w:val="Title"/);
  assert.match(xml, /Q1 launch brief/);
  assert.match(xml, /w:val="Heading1"/);
  assert.match(xml, /<w:b\/>/);
  assert.match(xml, /w:numId w:val="1"/);
  assert.match(xml, /w:ilvl w:val="1"\/><w:numId w:val="2"/);
  assert.match(xml, /line one<\/w:t><w:br\/><w:t xml:space="preserve">line two/);
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /&amp; peace &lt;of mind&gt;\./);
  const rels = execFileSync("unzip", ["-p", path, "word/_rels/document.xml.rels"], { encoding: "utf8" });
  assert.match(rels, /Target="https:\/\/example\.com\/\?a=1&amp;b=2" TargetMode="External"/);
});
