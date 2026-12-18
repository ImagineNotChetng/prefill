# Drive, Docs and Sheets

The six apps share one origin and one account. The three new paths use the Notes web build and load the workspace from `prefill-notes/apps/notes-web/src/suite`. Drive runs a second instance of the Notes encrypted-record API with its own identity and schema. Docs and Sheets save to it. Only Drive registers storage for the new apps. Existing apps keep their own encrypted blobs and expose references through the unlocked client. An attachment has one source. Reusing it adds encrypted link metadata. Independent uploads are distinct.

## Sheets

Sheets loads the IronCalc React editor and its XLSX WebAssembly runtime from the local web bundle. The editor runs in the browser on the main thread. Its native workbook bytes are base64-encoded inside the same authenticated encrypted Drive record as the title and attachment links. Only the current workbook is stored. Old sparse tabs convert in memory and are replaced on the first spreadsheet edit. Keep the editor and runtime versions pinned together and test old files before upgrading.

Select a range starting in the key column to sort or filter into a new linked sheet. CSV exports contain displayed values for the active sheet. XLSX exports contain the workbook. Both downloads are decrypted files.

## Local verification

Use sibling checkouts of prefill-accounts, prefill-notes, prefill-journal, prefill-tasks and prefill-ops. Run the following from the products directory after installing the web workspaces with their pinned pnpm versions. Use an empty local PostgreSQL database. The test launcher disables verification and runs only on loopback. It never needs production credentials.

```sh
export TEST_DATABASE_URL=postgres://localhost/prefill_suite_test
for app in accounts notes journal tasks
do
  (cd "prefill-$app" && cargo build && cargo test)
done
for app in notes journal tasks
do
  (cd "prefill-$app" && pnpm --filter "@prefill/$app-web" build && pnpm --filter "@prefill/$app-web" test)
done
TEST_BUCKET=1 node prefill-ops/ops/suite/local.mjs
```

Open [Drive](http://127.0.0.1:18405/drive/signup) or run the smoke test in another terminal. Use a fresh launcher for each run because the in-memory bucket deliberately interrupts the second part once. Stop it with Ctrl-C. The fixture is for disposable data and does not validate provider signatures.

```sh
TEST_BUCKET=1 node prefill-ops/ops/suite/smoke.cjs
```

The browser test uses Playwright. Set PLAYWRIGHT_MODULE to its installed directory and CHROMIUM_BIN to a Chromium binary if necessary. Omit TEST_BUCKET from the launcher to test inline storage. The launcher uses 18400 through 18406 and creates suiteqa_ schemas. Restarting clears the bucket. Use a fresh database for a fresh run.

## Release steps

1. Provision the prefill_drive schema and login. Set DRIVE_DATABASE_URL for the Notes compose stack. Use the Accounts README's APPS entry for the six routes. Only Drive gets an internal service URL among the new apps. Keep the existing price IDs and storage limits.
2. Run migrations through the application binaries. Deploy the storage APIs before Accounts. Old bulk deletion endpoints are removed. Restart the Accounts job only after all storage inventories are reachable. Do not roll back to an Accounts binary that still requests bulk purges.
3. The Drive API uses the existing S3-compatible settings and a drive/ key prefix. Allow the app origin to GET, PUT and HEAD and expose ETag. Configure cleanup for abandoned multipart transfers and disable bucket versioning. Test a file larger than 8 MiB against the actual provider, including retry, download and permanent removal. The current file ceiling is 100 MiB with object storage and 25 MiB inline.
4. Deploy the web builds, import the updated prefill_notes Caddy snippet and deploy the home Worker. Keep /notes/assets available because the four paths share a build. Verify the path proxies for /drive, /docs and /sheets and account email return URLs. Keep /internal routes private.
5. Include prefill_drive in the database recovery job. The Notes backup script accepts DATABASE_SCHEMA=prefill_drive and a separate destination. Keep an independent current encrypted object copy with a matching database dump. Verify account recovery and deletion handling in a restore rehearsal before launch. The local fixture never configures an off-site backup, DNS, Polar or outbound mail.

## View-only sharing

Drive files, Docs documents and Sheets spreadsheets have a Share action that creates a read-only
snapshot link. The dialog has three access modes and the owner can change between them at any time:

- **Only me** — sharing is off and the server copy is deleted. If sharing is turned on again later it
  creates a brand-new token and key, so old links never come back to life.
- **Anyone with the link** — no account needed. The per-share encryption key is carried in the URL
  fragment after `#k=`, so the server and proxies never see it. The viewer page fetches the
  encrypted snapshot and decrypts it in the browser.
- **Only people I add** — the owner adds recipient emails; Accounts resolves each exact email to the
  recipient's public sharing key (`POST /api/account/lookup`, verified accounts only) and the browser
  seals the share key to that key. The recipient must sign in to that prefill account to receive the
  wrapped key and view the item. Non-recipients get a private message even when signed in.

Switching between **Anyone with the link** and **Only people I add** rotates the share token and
re-encrypts the snapshot under the same share key, so links copied under the old mode stop working
immediately while existing account grants keep working on the new link. Removing a person blocks
their future opens; it does not rotate the share key for people who already viewed the item, so use
**Only me** and create a fresh link when full revocation is needed.

Viewers can read the item and download a copy (DOCX / Markdown / Print PDF for Docs, XLSX / CSV for Sheets,
the original bytes for Drive files), but cannot edit it, rename it, or see the owner's other files.
Folders and files above 25 MiB cannot be shared yet, and shared Docs/Sheets include their content
but not their Drive attachments. The link is a snapshot: the owner clicks **Update shared view**
after editing to refresh what viewers see. Anyone who already downloaded a copy keeps it.

Implementation: migration `0014_shares.sql` adds `shares` and `share_grants` to each product schema;
`shares.rs` exposes `/api/shares*` and `/api/shared/{token}`; the share ciphertext counts toward the
owner's storage and is removed when the item is permanently deleted or the account is purged.
Public links are capabilities with a 192-bit token plus the key in the fragment. Account grants
store the recipient email and sealed key; removing a grant stops future opens, but does not rotate
the share key. There is no expiry, comment, edit, or real-time collaboration support.

## Operational boundaries

- A save token detects concurrent writes. There is no user history or rollback. In-memory undo, unsynced encrypted drafts and interrupted transfers are temporary. An already-open editor can continue through an outage. A fresh unlock requires a reachable account service.
- The unlocked catalog reads the apps' encrypted records. Large existing libraries and inline attachments increase initial download and memory use. Load-test representative accounts before rollout. For legacy data, committed blobs rank as files. Old inline records with no classification default to the record class until rewritten. Task uploads made before the change can be indexed from existing task links. Already deleted files cannot be recovered.
- Cleanup exposes item IDs, byte counts, class and time to Accounts. Names and document contents remain encrypted. A user who keeps a document should also select its linked files. Deleting a file everywhere makes it unavailable after the next sync. Permanent deletion cannot revoke an already downloaded copy.
- The test environment exercises the local APIs and browser. Live storage, delivery of reminders, provider webhooks, off-site recovery and production proxy configuration require staging validation.
