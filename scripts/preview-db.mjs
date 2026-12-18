// Only manage the monorepo's disposable loopback database.
import { execFileSync } from "node:child_process";
import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const name = "prefill-monorepo-preview-19405";
const file = ".preview/postgres.env";
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
mkdirSync(".preview", { recursive: true, mode: 0o700 });
if (docker("ps", "-a", "--filter", "name=^/" + name + "$", "--format", "{{.Names}}") === name) {
  if (!existsSync(file)) throw Error("Missing local preview credentials");
  if (docker("inspect", "-f", "{{.State.Running}}", name) !== "true") docker("start", name);
} else {
  if (!existsSync(file)) {
    writeFileSync(file, "POSTGRES_PASSWORD=" + randomBytes(24).toString("hex") + "\nPOSTGRES_DB=prefill_preview\n",
      { flag: "wx", mode: 0o600 });
  }
  docker("run", "-d", "--name", name, "--env-file", file, "-p", "127.0.0.1:55493:5432", "postgres:17-alpine");
}
for (let i = 0; i < 60; i++) {
  try {
    docker("exec", name, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "prefill_preview");
    console.log("Local preview database ready");
    break;
  } catch (e) {
    if (i === 59) throw e;
    await wait(500);
  }
}
