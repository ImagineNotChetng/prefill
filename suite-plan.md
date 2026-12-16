# prefill · Drive, Docs and Sheets

Product plan · 16 December 2026 · Web first, personal accounts

[Local builds, integration tests and deployment notes](ops/suite/README.md) describe the implementation and release checks.

Keep one prefill subscription across Notes, Journal, Tasks, Drive, Docs and Sheets. Build Drive's file model first. Ship a small Drive and Docs together so the first release already answers why someone would keep a document here. Add Sheets once offline editing and recovery work across devices.

## What people should experience

From a project folder, create a proposal in Docs and a budget in Sheets. Each opens immediately, saves into the folder, and appears in the editor's Recents. Moving the folder preserves links. Attach the budget to a note as a private reference without copying it. Export the project with readable filenames and open formats from the browser.

| App | Primary surface | First release | Later |
| --- | --- | --- | --- |
| Drive | Branching folder tree, dense file list, segmented usage bar | Folders, drag and drop, resume, local image/PDF preview, search by name, move, trash, restore, download | Desktop sync, public links, full text across files |
| Docs | Quiet writing canvas, collapsible outline, small print preview | Notes' Tiptap base, headings, tables, images, links, undo, Markdown import/export, print to PDF | DOCX fidelity, page layout, comments |
| Sheets | Virtualized grid, formula bar, sheet tabs, pixel selection handle | CSV import/export, multiple tabs, typed values, ranges, relative and absolute references, SUM, AVERAGE, COUNT, IF, sort, filter, undo | XLSX round trips, charts, pivots |

Notes stays the fastest place to capture ideas in notebooks. Docs is for work someone will finish and send. Offer “Make a document” as an explicit copy with a backlink. Show every existing and new attachment in the owner’s Drive. Keep the original when converting an uploaded CSV and show that the new workbook uses additional storage.

Reuse the actual Notes Geist and Geist Mono fonts, monochrome themes, pixel glyphs, app menu, resizable panels, focus styles, shortcuts and account screens. Dither previews while decrypting. Keep writing and grid navigation visually still. Cmd/Ctrl+K searches commands, arrow keys navigate files or cells, Escape returns focus. On phones prioritize browsing, writing and single-cell edits. Support reduced motion and keyboard-only operation.

## Build sequence and release checks

1. **Prove one file end to end.** Add /drive, /docs and /sheets to the shared app registry, proxy, app switcher, auth redirects and self-host configuration behind flags. Create a blank Doc from Drive, edit offline, reconnect, rename from another device, reopen by ID, export and delete. Verify the quota returns to baseline after permanent deletion. This is the first engineering milestone.
2. **Drive beta.** Extract the Notes upload ledger and browser crypto into reusable modules. Start with Notes' 100 MiB file ceiling, then test a 2 GiB beta cap on supported browsers with streaming downloads. Simulate an interrupted upload, concurrent reservations, an expired URL, a corrupt chunk and a failed delete. Restore a complete test account from backup before inviting users.
3. **Docs release alongside Drive.** Share the editor primitives and sync client. Test print output, large pasted images, offline edits on two devices, trash restoration and complete export. Open both apps to existing subscribers at their current price.
4. **Sheets beta.** Prototype the formula engine during Drive work. Check licensing for hosted and self-hosted distribution before adoption. Run calculations in a worker with no network or arbitrary code execution. Store sparse cell blocks, recalculate dependencies, detect cycles and bound expensive work. Test 10,000 × 20 populated cells on a midrange laptop, pasted ranges, sort with formulas, decimal/date locales and safe CSV export. Warn that CSV drops formatting, tabs and formulas when exporting values.
5. **Expand only after measurement.** Track aggregate activation, successful restores, sync conflicts, upload failures, free-to-paid conversion and costs. Keep content, names, formulas and keys out of telemetry. Defer multi-user collaboration across all three.

## One account and one copy of each item

- Keep the existing same-origin session, Rust prefill-account client, verification, recovery, devices, billing and Polar checkout. A valid session and an unlocked vault are separate states. Review the existing window.name handoff before expanding it. Restrict navigation to registered same-origin routes, clear transient keys on lock and logout, and ask for unlock in fresh tabs. Isolate untrusted previews from the app origin.
- Use three web entry points and one new Drive API with a dedicated Postgres schema. Drive owns the catalog, blob ledger and quota for all three. Docs and Sheets are editors over that API. This deliberately avoids three separate file stores. Register Drive once for recount, lapse handling and account purge. Derive editor usage breakdowns from the catalog without adding them again in Accounts.
- Each item has a stable random ID, owner, parent, kind, current save token and trash state. Encrypt titles, contents, filenames, thumbnails and search data locally. Wrap a random file key with the existing account key. The service still sees sizes, timing, item relationships and kinds. Document that metadata exposure. Search the decrypted index locally.
- **No versioning across any app.** Keep only the current content. No saved history, checkpoints or rollback. Undo and redo live in memory for the editing session. Trash can restore a deleted item only in its last saved state.
- Store small encrypted records in Postgres and chunk large files into private R2 objects. Stage replacements, verify integrity, then atomically swap the current pointer and queue superseded chunks for immediate cleanup with retries. Disable object versioning. Use the current save token only to reject stale writes. Keep the latest unsynced draft encrypted in IndexedDB. If another device saved first, let the user reconcile or export local edits before retrying. Never silently overwrite either side.
- Reserve ciphertext bytes through Accounts with a stable operation ID before issuing short-lived upload URLs. Include active reservations in hourly recounts even during long uploads. Verify final object lengths and commit the manifest atomically. Expire abandoned uploads and retry cleanup. Release quota once after confirmed deletion. Use authenticated chunks with unique nonces and an authenticated manifest binding order, length and upload ID. Keep crypto and transfers off the main thread.
- Charge once for live data, trash and pending uploads. Reserve only net growth on replacement and release any shrinkage after commit. References cost only their own metadata. Show the breakdown, warn at 80% and 95%, and offer permanent removal. Proposed trash retention is 30 days, subject to earlier downgrade cleanup. Backups are an operator cost.
- Maintain a single independent encrypted recovery copy of current objects and matching database state for disaster recovery only. Replace it after each successful refresh. Propagate deletions and replay deletion markers before reopening a restored service. Target at most 24 hours of lost changes. Test recovery monthly, including account keys. Apply the same approach to self-hosting.

### Every attachment appears in Drive

Drive → Attachments is an automatic view across Notes, Journal, Tasks, Docs, Sheets, Drive and future apps. Include pasted images, scans, recordings and embedded uploads. Filter by app, size or date. Show “Used in” with links back to each source after unlock. Keep source text private. Every attachment picker offers upload and “Choose from Drive”.

- Give every file one owner-scoped ID. Store links from source items to that ID. A file used in three apps appears once and consumes its file bytes once. Moving or renaming it preserves every link. Separate uploads remain separate files.
- New uploads go through Drive. Record pending links until the source save succeeds, reconcile failed saves and make retries idempotent.
- **Remove attachment** is the default in every app. Unlink just that occurrence. Keep the file in Drive even after the last link is removed. Other references continue to work.
- **Delete everywhere** is a separate action in every attachment menu and Drive. Show all affected items and require confirmation. Move the file to Drive Trash, making it unavailable across apps. Restore reconnects the links. Permanent removal frees the bytes once and leaves a missing-file marker in each source.
- Backfill existing app blobs by app and blob ID. Keep the original app responsible for bytes and downloads until ownership transfers. Use an unlocked client to index encrypted names and references and extract inline attachments, including old records with no object-store entry. Track indexing progress per app. Avoid double charges during migration, verify decrypted content before retiring old data and reconcile totals against Accounts.
- Release check for every app: upload, reuse in another app, find from Drive, follow source links, rename, unlink the last reference, reattach, use Delete everywhere, restore and permanently remove. Repeat for legacy and offline data. Confirm one storage charge and no cross-account visibility.

### Downgrade to the shared 100 MB allowance

Start only when paid access actually ends and total usage exceeds 104,857,600 bytes. Ordinary free accounts stay within quota through write limits. Keep the existing 60-day grace period and reminder schedule.

1. Send email and show in-app warnings on days 0, 30 and 53. Include total usage, bytes to free, deadline, export, renewal and a link to review what will be removed. Show decrypted names only inside the unlocked app. Allow users to choose what to keep within the allowance. Allow reading, downloading and reducing usage throughout. Block net growth.
2. Require all three successful sends and at least seven days after the final send. Retry missed sends and extend the deadline. Cancel cleanup on renewal or return to quota. If the affected set expands, update the preview and repeat the final warning before deleting newly affected items.
3. Replace the current all-files purge with one account-wide cleanup list. Honor the user’s keep choices within the allowance. Empty trash first, then permanently delete uploaded files and attachments oldest first. Only if usage still exceeds 100 MB, delete native documents and records oldest first across all apps. Use creation time and stable ID to break ties. Show every affected reference and count shared bytes once. Delete whole items only.
4. Serialize cleanup with billing and usage changes. Reconcile usage, exclude expired upload reservations, recheck plan and quota before each removal and stop immediately at or below 100 MB. Retry by item ID without releasing bytes twice. Send a summary of removals and remaining usage. Keep full account deletion separate.
5. Explicitly flag native documents and records at risk in reminders and the unlocked preview. Apply the same warning period before removing them. Preserve the integrity of remaining records and prevent stale offline devices from recreating deleted items automatically.

Verify repeated saves leave one current item and no retrievable prior content. Test a 112 MB account with a 12 MB eligible file, a single oversized file, shared references, renewal mid-cleanup, delayed reminders, manual cleanup during grace, retries and a records-only account. Check that reaching 100 MB stops the job across all apps.

## Pricing decision

Offer exactly two hosted tiers. Free includes 100 MB. The single paid subscription includes 100 GB for $5 monthly or $50 annually. All six apps included. Self-hosting remains free with user-supplied storage. Show the annual equivalent of $4.17/month and the $10 saving. Say “100 MB shared across all apps” on the home page. Avoid promising a storage match with larger providers.

[Google One](https://one.google.com/about/plans) lists 15 GB free and 100 GB at $1.99/month. [Proton Drive](https://proton.me/drive/pricing) lists 5 GB free and 200 GB at $4.99/month. These are USD monthly comparisons. The stronger reason to pay for prefill is one private workflow across six tools. Test that proposition with existing users and track whether they return to a second app.

### Monthly economics per paid account in USD

The billing migration grants 100 GiB, or 107.37 decimal GB. Budget conservatively using decimal vendor GB. [R2 Standard](https://developers.cloudflare.com/r2/pricing/) announced $0.0185/GB-month for new subscriptions from January 2027 and existing ones from March 15, up from $0.015. Model the higher rate plus one full independent [B2](https://www.backblaze.com/cloud-storage/pricing) copy at $6.95/TB-month. This is a file-heavy scenario. Actual database costs and backup churn need measurement.

[Polar Starter](https://polar.sh/docs/merchant-of-record/fees) at 5% + $0.50 leaves $4.25 per monthly payment or $47/year ($3.92/month). Confirm the actual merchant tier. A non-US card adds 1.5%, reducing these figures by $0.075 and $0.0625 per month respectively before any tax effects.

| Average stored GiB | Primary + backup | Left on monthly | Left on annual per month |
| ---: | ---: | ---: | ---: |
| 10 | $0.27 | $3.98 | $3.64 |
| 25 | $0.68 | $3.57 | $3.23 |
| 50 | $1.37 | $2.88 | $2.55 |
| 75 | $2.05 | $2.20 | $1.87 |
| 100 | $2.73 | $1.52 | $1.18 |
| 200 hypothetical | $5.47 | −$1.22 | −$1.55 |

Monthly remainder = (price × 0.95 − 0.50) / months billed − GiB × 1.073741824 × (0.0185 + 0.00695). Excludes compute, Postgres, requests, backup overhead, recovery traffic, support, free and lapsed users, payouts, refunds and tax-related fees. R2 direct egress is free. At posted rates 10,000 Class A and 100,000 Class B operations cost $0.081 before allowances. Avoid an object write per keystroke.

At 1,000 annual subscribers averaging 25 GiB and 10,000 full free accounts at 100 MiB each, roughly $3,207/month remains before other costs. A single $5 month followed by two unpaid months at full usage costs about $8.20 in storage against $4.25 net. Track churn and retained bytes from day one.

Proposed review threshold: keep at least $2 per annual subscriber per month after payment and modeled storage costs. That allows about 70 GiB average before other costs. Measure total billed storage including backup overhead and inactive accounts per paying account. If the threshold fails, evaluate cheaper primary storage or a higher price for new signups.

## Local implementation references

- [Account contract](../prefill-accounts/README.md), [limits](../prefill-accounts/apps/accounts-api/migrations/0002_billing.sql), [prices](../prefill-accounts/apps/accounts-api/migrations/0003_prices.sql), [lapse rules](../prefill-accounts/apps/accounts-api/src/lapse.rs)
- [Notes file flow](../prefill-notes/README.md), [switcher](../prefill-notes/apps/notes-web/src/AppMenu.tsx), [unlock handoff](../prefill-notes/apps/notes-web/src/handoff.ts), [styles](../prefill-notes/apps/notes-web/src/styles.css)
- [Public offer](../prefill-home/public/index.html) and [shared routing](shared-caddy.Caddyfile)
