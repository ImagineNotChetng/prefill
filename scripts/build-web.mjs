import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const products = ["notes", "journal", "tasks"];
const build = (name) => execFileSync("pnpm", ["--filter", name, "build"], { stdio: "inherit" });
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/landing", { recursive: true });
for (const product of products) {
  build(`@prefill/${product}-web`);
  cpSync(`prefill-${product}/apps/${product}-web/dist`, `dist/${product}`, { recursive: true });
  build(`@prefill/${product}-landing-web`);
  cpSync(`prefill-${product}/apps/landing-web/dist`, `dist/landing/${product}`, { recursive: true });
}
for (const product of ["drive", "docs", "sheets"]) {
  cpSync("dist/notes", `dist/${product}`, { recursive: true });
}
