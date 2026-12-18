# Suite deployment candidate

This configuration is for staging review. It does not publish ports, create
a database, change the shared proxy or deploy the separate Workers. There is
no automatic push or deployment on commit.

## Configuration

Build from the repository root with a frozen pnpm install and `pnpm build`.
Set `NOTES_VITE_SENTRY_DSN`, `JOURNAL_VITE_SENTRY_DSN` and
`TASKS_VITE_SENTRY_DSN` separately when reporting is enabled. The Notes build
also serves Drive, Docs and Sheets. Configure the existing tracker origin on
the web container. The landing listeners are 8201, 8202 and 8203 respectively.

Set `PREFILL_CONFIG_DIR` to a directory outside the checkout readable by UID
10001. Supply five explicit dotenv files with literal values, including the
settings previously supplied by Compose. Keep database roles, object prefixes,
schema names, app identities, billing, mail, push, cookies and storage limits
unchanged. Each file needs its own DATABASE_URL. Drive uses the resolved Drive
connection string as DATABASE_URL. Never reuse preview settings.

| File | BIND_ADDR | APP_ID | DATABASE_SCHEMA |
| --- | --- | --- | --- |
| accounts.env | 0.0.0.0:8090 | omit | prefill_accounts |
| notes.env | 0.0.0.0:8080 | notes | prefill_notes |
| drive.env | 0.0.0.0:8084 | drive | prefill_drive |
| journal.env | 0.0.0.0:8082 | journal | prefill_journal |
| tasks.env | 0.0.0.0:8083 | tasks | prefill_tasks |

Use the same internal token across services. Set ACCOUNTS_URL to
`http://127.0.0.1:8090` in each product. In Accounts APPS, preserve all public
URLs and point internal inventory URLs at the four loopback listeners above.
Docs and Sheets use Drive and have no independent inventory URL. Keep the
existing trusted proxy settings behind the shared edge only.

## Checks before cutover

1. Use a staging network for SHARED_NETWORK and isolated data and credentials.
   Validate with `docker compose -f deploy/compose.yml config -q`. Build both
   images there. Compare the existing migration ledgers with the embedded SQL.
2. Generate edge rules with `node scripts/edge.mjs`. Review them against the
   live configuration. Replace the existing product snippets and redirects
   together, preserving unrelated routes. Keep internal endpoints private.
3. Rehearse restoring database and encrypted object backups together. Verify
   sign-in, vault recovery, legacy offline sync, upload retries, sharing,
   quotas, reminders, provider webhooks and the backup and reporting jobs.
   Update jobs that refer to old container names. The new CLI accepts
   `prefill-api stats /config/accounts.env` and `prefill-api vapid-keys`.
4. Avoid running two copies of cleanup, reminders or billing workers on the
   same data. At an approved cutover, drain traffic and stop old workers
   before starting the replacement. Verify all routes before reopening.
   Retain the previous images, settings and proxy config. If checks fail,
   stop the replacement before restoring the old stack. Verify schema
   compatibility before restarting any previous binary. Never overwrite
   post-cutover writes with a stale backup.

## Local Docker rehearsal

Run from the repository root with Docker Compose, Node, pnpm, AWS CLI and
Playwright with Chromium installed. Set PLAYWRIGHT_MODULE and CHROMIUM_BIN
if the browser tools are outside the default search paths. The local overlay
uses a dedicated network, a separate Postgres cluster with five roles, RustFS
and Mailpit. Only ports 19505–19507 on loopback are published.

```sh
pnpm install --frozen-lockfile
sh scripts/stage.sh build
sh scripts/stage.sh up
sh scripts/stage.sh test
sh scripts/stage.sh mail
sh scripts/stage.sh stop
```

The browser test creates disposable records and permanently deletes only its
own test upload. The API test signs local subscription events and checks the
reminder worker with no recipients. The mail step restarts the API and edge
with verification required, captures SMTP locally and exercises recovery.
Run the up step again to return to browser test mode. The stop step leaves
test data and configuration in place. Keep the ignored .preview directory
private and use only synthetic accounts. Never point this overlay at live
databases, payment credentials or storage.
