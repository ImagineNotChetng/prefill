// Writes the rendered page and its structured data into dist/index.html.
import { readFileSync, writeFileSync } from "node:fs";
import { html, structuredData } from "../node_modules/.prerender/prerender.js";

const file = new URL("../dist/index.html", import.meta.url);
const page = readFileSync(file, "utf8");
const root = '<div id="root"></div>';
if (!page.includes(root) || !page.includes("</head>")) throw new Error("dist/index.html has no root or head to fill");
const data = JSON.stringify(structuredData).replace(/</g, "\\u003c");
writeFileSync(
  file,
  page
    .replace(root, () => `<div id="root">${html}</div>`)
    .replace("</head>", () => `  <script type="application/ld+json">${data}</script>\n  </head>`),
);
