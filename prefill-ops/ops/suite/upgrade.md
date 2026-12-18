# Local upgrade regression

`upgrade.cjs` seeds a synthetic account through the old browser builds, then
keeps the same Chromium profile open while the preview changes to the unified
stack. It checks successful encrypted writes and verifies the saved Notes,
Journal, Tasks, Drive, Docs and Sheets content through the new UI. It also
checks a Drive download, a Docs attachment and a Sheets formula export.

Use a disposable local database. Both previews must use the same database,
schemas, origin, cookie settings and authentication secret. Keep the browser
origin and port unchanged. If external file storage is enabled, both previews
must use the same bucket and object-key configuration so existing encrypted
files remain available. For inline storage, leave it disabled on both. The
script only accepts loopback HTTP origins.

The default local preview generates a new authentication secret at startup
and its in-memory bucket disappears when it stops. For this test use a
disposable staging configuration with a persistent secret and bucket, or
configure both preview copies to read the same test secret and use the same
separately running local bucket. Keep test secrets outside version control.
Stop the old API before starting the new one to avoid duplicate background jobs.

From the monorepo root, start the old preview and run the test in another
terminal. Set `PLAYWRIGHT_MODULE` and `CHROMIUM_BIN` to installed paths when
needed. The gate file must be absent initially.

```sh
UPGRADE_ORIGIN=http://127.0.0.1:19605 \
UPGRADE_GATE=/private/tmp/prefill-upgrade-ready \
PLAYWRIGHT_MODULE=/path/to/playwright \
CHROMIUM_BIN=/path/to/chromium \
node prefill-ops/ops/suite/upgrade.cjs
```

After `SEED COMPLETE`, stop the old preview and start the unified preview
against the same disposable database. Once it is healthy, release the test.

```sh
touch /private/tmp/prefill-upgrade-ready
```

The test reloads the existing tab and unlocks with the test password if needed.
It creates and removes a temporary Chromium profile. The database retains the
synthetic account and records until the disposable database is removed. Remove
the gate file before the next run. `UPGRADE_WAIT_MS` can extend the default
30-minute wait for the switch.
