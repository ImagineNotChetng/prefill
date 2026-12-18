// Exercise the old and new stacks on the same disposable database and origin.
// Run with the old stack first. When SEED COMPLETE appears, switch stacks,
// then create UPGRADE_GATE. See upgrade.md for the full contract.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const origin = new URL(process.env.UPGRADE_ORIGIN || "http://127.0.0.1:19605");
assert.equal(origin.protocol, "http:", "Use a local HTTP preview");
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Use a loopback preview");
assert.ok(origin.port && origin.pathname === "/" && !origin.search && !origin.hash && !origin.username && !origin.password,
  "UPGRADE_ORIGIN must be a loopback origin with an explicit port");
const gate = process.env.UPGRADE_GATE;
assert.ok(gate && path.isAbsolute(gate), "Set UPGRADE_GATE to an absolute temporary file path");
const password = "local-upgrade-test-password";
const id = randomUUID();
const email = `upgrade-${id}@example.org`;
const marker = `private-${id}`;
const names = {
  file: `File ${id}.txt`, note: `Note ${id}`, journal: `Journal ${id}`,
  task: `Task ${id}`, doc: `Document ${id}`, sheet: `Sheet ${id}`,
  noteBody: `${marker} note`, journalBody: `${marker} journal`, taskBody: `${marker} task`,
  docBody: `${marker} document`, fileBody: `${marker} file`,
};

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function exists(file) {
  try { await fs.access(file); return true; }
  catch (e) { if (e.code === "ENOENT") return false; throw e; }
}

(async () => {
  assert.equal(await exists(gate), false, "The gate file must not exist when the test starts");
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "prefill-upgrade-profile-"));
  let context;
  const writes = new Map();
  const violations = [];
  try {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.CHROMIUM_BIN || undefined, acceptDownloads: true,
    });
    const p = context.pages()[0] || await context.newPage();
    p.setDefaultTimeout(45000);
    await p.addInitScript(() => Object.defineProperty(window, "showDirectoryPicker", { value: undefined }));
    p.on("pageerror", error => console.error("Browser error:", error.message));
    p.on("console", message => {
      if (message.type() === "error" && /^(TypeError|Error|RangeError):/.test(message.text()))
        console.error("Browser error:", message.text().split("\n")[0]);
    });
    // Inspect only encrypted record traffic. Do not print payloads or keys.
    p.on("request", req => {
      const url = new URL(req.url());
      if (url.origin !== origin.origin || req.method() !== "PUT" || !/\/api\/records\//.test(url.pathname)) return;
      try {
        const body = req.postDataJSON();
        if (typeof body?.ciphertext !== "string" || !body.ciphertext || req.postData().includes(marker))
          violations.push("Record write was not ciphertext-only");
      } catch { violations.push("Record write was not JSON"); }
    });
    p.on("response", res => {
      const url = new URL(res.url());
      const m = url.pathname.match(/^\/(notes|journal|tasks|drive)\/api\/records\//);
      if (url.origin === origin.origin && m && res.request().method() === "PUT" && res.ok())
        writes.set(m[1], (writes.get(m[1]) || 0) + 1);
    });
    const click = name => p.getByText(name, { exact: true }).first().click();
    const waitWrite = source => p.waitForResponse(res => {
      const url = new URL(res.url());
      return url.origin === origin.origin && url.pathname.startsWith(`/${source}/api/records/`) &&
        res.request().method() === "PUT" && res.ok();
    }, { timeout: 45000 });
    const changeAndSave = async (source, action) => {
      const saved = waitWrite(source);
      await action();
      await saved;
    };
    const ready = async () => {
      // A reload needs the password because unlocked keys live in memory.
      await p.locator('.app-rail, input[name="password"]').first().waitFor();
      if (await p.getByText("Unlock your workspace", { exact: true }).isVisible()) {
        await p.fill('[name="password"]', password);
        await click("Unlock");
      } else if (await p.getByText("Sign in", { exact: true }).first().isVisible() &&
                 await p.locator('[name="password"]').isVisible()) {
        throw Error("The preview lost the session; preserve the account cookie and auth secret across the switch");
      }
      await p.locator(".app-rail").waitFor();
    };
    const go = async name => {
      await p.locator(".app-rail").getByRole("link", { name, exact: true }).click();
      await p.waitForURL(url => url.origin === origin.origin && url.pathname.startsWith(`/${name.toLowerCase()}/`));
      await ready();
    };

    await p.goto(`${origin.origin}/drive/signup`);
    await p.fill('[name="email"]', email);
    await p.fill('[name="new-password"]', password);
    await p.fill('[name="confirm-password"]', password);
    await click("Continue");
    await p.check('[type="checkbox"]');
    await click("Create account");
    await p.waitForSelector(".library");
    await changeAndSave("drive", () => p.setInputFiles('[type="file"]', {
      name: names.file, mimeType: "text/plain", buffer: Buffer.from(names.fileBody),
    }));
    await p.locator(".listing").getByText(names.file, { exact: true }).waitFor();

    await go("Notes");
    await p.keyboard.press("Alt+n");
    await p.getByLabel("Page title").fill(names.note);
    await changeAndSave("notes", () => p.getByRole("textbox", { name: "Page text" }).fill(names.noteBody));
    await p.locator('[title="Saved. Encrypted in this browser."]').first().waitFor();

    await go("Journal");
    await click("+ New journal");
    await p.getByPlaceholder("Daily").fill(names.journal);
    await changeAndSave("journal", () => click("Create journal"));
    await changeAndSave("journal", () => p.getByRole("textbox", { name: "Today's entry" }).fill(names.journalBody));
    await p.getByText("Saved, encrypted", { exact: true }).waitFor();

    await go("Tasks");
    await p.keyboard.press("c");
    await p.getByPlaceholder("What needs doing?").fill(names.task);
    await changeAndSave("tasks", () => click("Add task"));
    await click(names.task);
    await changeAndSave("tasks", () => p.getByPlaceholder("Add notes").fill(names.taskBody));
    await p.getByText("Synced · encrypted", { exact: true }).waitFor();

    await go("Docs");
    await p.click(".rail .solid");
    await p.fill(".title", names.doc);
    await changeAndSave("drive", () => p.locator(".ProseMirror").fill(names.docBody));
    await p.click('[title="Attach a file from Drive"]');
    await click(names.file);
    await p.getByText("Saved", { exact: true }).first().waitFor();

    await go("Sheets");
    await p.click(".rail .solid");
    await p.fill(".title", names.sheet);
    await p.locator(".ic-worksheet-sheet-container").click({ position: { x: 60, y: 40 } });
    await changeAndSave("drive", async () => {
      for (const value of ["4", "5", "=SUM(A1:A2)"]) {
        await p.keyboard.type(value);
        await p.keyboard.press("Enter");
      }
    });
    await p.getByText("Saved", { exact: true }).first().waitFor();
    assert.deepEqual(violations, []);
    for (const source of ["notes", "journal", "tasks", "drive"])
      assert.ok(writes.get(source), `No successful encrypted ${source} write`);
    console.log("SEED COMPLETE — switch stacks, then create the gate file:", gate);
    const deadline = Date.now() + Number(process.env.UPGRADE_WAIT_MS || 1800000);
    while (!(await exists(gate))) {
      if (Date.now() > deadline) throw Error("Timed out waiting for the upgrade gate");
      await delay(1000);
    }

    // Reload the existing tab to force the new assets and a password unlock.
    await p.reload();
    await ready();
    // The sheet's URL can contain an item hash and reopen its editor on reload.
    await go("Drive");
    await go("Sheets");
    await p.locator(".listing").getByText(names.sheet, { exact: true }).waitFor();
    await p.locator(".listing").getByText(names.sheet, { exact: true }).click();
    await click("File ▾");
    const [csv] = await Promise.all([p.waitForEvent("download"), click("Export values · CSV")]);
    assert.equal(await fs.readFile(await csv.path(), "utf8"), '"4"\r\n"5"\r\n"9"');
    await go("Docs");
    await p.locator(".listing").getByText(names.doc, { exact: true }).click();
    await p.locator(".ProseMirror").getByText(names.docBody, { exact: true }).waitFor();
    await p.locator(".ProseMirror").getByText(names.file, { exact: true }).waitFor();
    await go("Drive");
    await p.locator(".listing").getByText(names.file, { exact: true }).click();
    const [download] = await Promise.all([p.waitForEvent("download"), click("Download")]);
    assert.equal(await fs.readFile(await download.path(), "utf8"), names.fileBody);
    await click("Close ×");
    await go("Notes");
    await p.getByText(names.note, { exact: true }).first().click();
    assert.equal((await p.getByLabel("Page text").innerText()).trim(), names.noteBody);
    await go("Journal");
    assert.equal(await p.getByRole("textbox", { name: "Today's entry" }).inputValue(), names.journalBody);
    await go("Tasks");
    await click(names.task);
    assert.equal(await p.getByPlaceholder("Add notes").inputValue(), names.taskBody);
    assert.deepEqual(violations, []);
    console.log("UPGRADE PASSED — encrypted content, links, formula and app navigation verified");
  } finally {
    if (context) await context.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
})().catch(e => { console.error("UPGRADE FAILED:", e.message); process.exitCode = 1; });
