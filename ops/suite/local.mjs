// Run against a dedicated local test DB with built web and API binaries.
import { createServer, request } from "node:http";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const db = new URL(process.env.TEST_DATABASE_URL);
if (!["127.0.0.1", "localhost"].includes(db.hostname)) throw Error("Use a disposable local database");
const ports = { accounts: 18400, notes: 18401, journal: 18402, tasks: 18403, drive: 18404 };
const apps = ["notes", "journal", "tasks", "drive", "docs", "sheets"];
const base = "http://127.0.0.1:18405";
const env = {
  DATABASE_URL: db.href,
  AUTH_SECRET: randomBytes(32).toString("hex"),
  INTERNAL_TOKEN: randomBytes(32).toString("hex"),
  ACCOUNTS_URL: "http://127.0.0.1:18400",
  REQUIRE_EMAIL_VERIFICATION: "false",
  COOKIE_SECURE: "false",
  APPS: apps.map((a) => a + "=" + base + "/" + a + (ports[a] ? "|http://127.0.0.1:" + ports[a] : "")).join(","),
};
if (process.env.TEST_BUCKET === "1") Object.assign(env, (await import("./bucket.mjs")).startBucket());
const children = [];
function stop() {
  for (const child of children) child.kill();
  process.exit();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
for (const [app, port] of Object.entries(ports)) {
  const binary = app === "drive" ? "notes" : app;
  const child = spawn(root + "prefill-" + binary + "/target/debug/" + binary + "-api", [], {
    cwd: "/tmp",
    stdio: "inherit",
    env: { ...env, BIND_ADDR: "127.0.0.1:" + port, APP_ID: app, DATABASE_SCHEMA: "suiteqa_" + app },
  });
  children.push(child);
  child.on("exit", stop);
}
createServer(async (req, res) => {
  const [, app, ...tail] = new URL(req.url, base).pathname.split("/");
  if (!apps.includes(app)) {
    res.writeHead(404);
    return res.end();
  }
  if (tail[0] === "api") {
    const port = ["auth", "account", "billing"].includes(tail[1]) ? ports.accounts : ports[app] || ports.drive;
    const proxy = request(
      {
        hostname: "127.0.0.1",
        port,
        path: req.url.slice(app.length + 1),
        method: req.method,
        headers: { ...req.headers, "x-prefill-app": app },
      },
      (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    proxy.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(proxy);
    return;
  }
  const web = ["drive", "docs", "sheets"].includes(app) ? "notes" : app;
  const path = tail.join("/");
  const file = path.includes(".") ? path : "index.html";
  const type = {
    html: "text/html",
    js: "text/javascript",
    wasm: "application/wasm",
    css: "text/css",
    svg: "image/svg+xml",
    woff2: "font/woff2",
    png: "image/png",
    webmanifest: "application/manifest+json",
  }[file.split(".").at(-1)];
  try {
    const data = await readFile(root + "prefill-" + web + "/apps/" + web + "-web/dist/" + file);
    res.writeHead(200, { "Content-Type": type || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(18405, "127.0.0.1", () => console.log(base + "/drive/"));
