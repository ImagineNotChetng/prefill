import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const products = ["notes", "journal", "tasks"];
function build(name, product) {
  const env = { ...process.env };
  // Product-specific reporting projects share the same web image.
  const dsn = env[product.toUpperCase() + "_VITE_SENTRY_DSN"];
  if (dsn !== undefined) env.VITE_SENTRY_DSN = dsn;
  execFileSync("pnpm", ["--filter", name, "build"], { stdio: "inherit", env });
}
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/landing", { recursive: true });
for (const product of products) {
  build(`@prefill/${product}-web`, product);
  cpSync(`prefill-${product}/apps/${product}-web/dist`, `dist/${product}`, { recursive: true });
  build(`@prefill/${product}-landing-web`, product);
  cpSync(`prefill-${product}/apps/landing-web/dist`, `dist/landing/${product}`, { recursive: true });
}
for (const product of ["drive", "docs", "sheets"]) {
  cpSync("dist/notes", `dist/${product}`, { recursive: true });
}
