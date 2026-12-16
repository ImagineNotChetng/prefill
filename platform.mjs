// Materialize only the shared web source, never the backend or local environment.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, copyFileSync, writeFileSync, readFileSync } from "node:fs";

const revision = "ddc48f7f5d7e176013c9ea06f7d08174c3652077";
const git = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 8 * 1024 * 1024 });
const hasRevision = (repo) => {
  try {
    git(repo, "rev-parse", "--verify", "--quiet", revision + "^{commit}");
    return true;
  } catch {
    return false;
  }
};
const dir = ".platform/web";
const files = readdirSync("src", { withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => f.name);
if (!existsSync(dir + "/ready") || readFileSync(dir + "/ready", "utf8") !== revision) {
  const local = "../prefill-notes";
  let repo = local;
  if (!existsSync(local + "/.git") || !hasRevision(local)) {
    repo = ".platform/cache";
    mkdirSync(repo, { recursive: true });
    if (!existsSync(repo + "/HEAD")) git(repo, "init", "-q", "--bare");
    if (!hasRevision(repo)) git(repo, "fetch", "--depth=1", "https://github.com/sahil0x01/prefill-notes.git", revision);
  }
  const archive = git(
    repo,
    "archive",
    revision + ":apps/notes-web/src",
    ".",
    ...files.map((f) => ":(exclude)suite/" + f),
  );
  mkdirSync(dir, { recursive: true });
  execFileSync("tar", ["-xf", "-", "-C", dir], { input: archive });
  writeFileSync(dir + "/ready", revision);
}
for (const file of files) {
  const dest = dir + "/suite/" + file;
  copyFileSync("src/" + file, dest);
}

const css = dir + "/styles.css";
const styles = readFileSync(css, "utf8");
if (!styles.includes('@source "./";')) writeFileSync(css, styles + '\n@source "./";\n@source "../../src";\n');
writeFileSync(
  ".platform/tsconfig.json",
  JSON.stringify({
    extends: "../tsconfig.json",
    include: ["web", "../vite.config.ts"],
    exclude: ["**/*.test.ts"],
  }),
);

if (process.argv.includes("--dev")) {
  const { watch } = await import("node:fs");
  const { createServer } = await import("vite");
  const server = await createServer({ server: { open: process.argv.at(-1) } });
  watch("src", (_, file) => {
    if (files.includes(file) && existsSync("src/" + file)) copyFileSync("src/" + file, dir + "/suite/" + file);
  });
  await server.listen();
  server.printUrls();
}
