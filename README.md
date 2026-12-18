# Prefill workspace

The Rust workspace contains the API services and the `prefill-ruy` coding agent. The web workspace contains the Notes,
Journal and Tasks applications and their landing pages. Drive, Docs and Sheets use
the shared Notes web application, which selects the product from the URL.

## Web

Use Node 24 or newer and pnpm 12.21.0.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

The build writes static applications to `dist/{notes,journal,tasks,drive,docs,sheets}`
and independently built landing pages to `dist/landing/{notes,journal,tasks}`.
Shared application assets use the /notes/ prefix. Landing pages retain their
original root-relative URLs and should be served on their respective hosts.

For local development, run an application with
`pnpm --filter @prefill/notes-web dev` (or substitute journal or tasks).
Landing pages can be run with `pnpm --filter @prefill/notes-landing-web dev`.

The local suite preview is available with `pnpm preview` after building the
services and following the setup in `prefill-ops/ops/suite/README.md`.

## Local suite

Use Docker Desktop, Rust stable and the web tools above. From a fresh checkout,
run `pnpm install --frozen-lockfile` and `pnpm dev`. This builds the API and web
assets, starts a dedicated Postgres 17 container and opens a listener at
[Drive signup](http://127.0.0.1:19405/drive/signup). Use disposable data. The
preview disables email verification, uses temporary keys and never loads
product environment files. Ctrl-C stops the server. The database persists until
its container and volume are removed. Stop it with
`docker stop prefill-monorepo-preview-19405`.

For a rebuild, run `pnpm build:api` and `pnpm build`, then `pnpm preview`.
See [browser and database checks](prefill-ops/ops/suite/README.md) for the
multipart upload fixture and test commands.

## Repository map

- `prefill-api` runs Accounts, Notes, Drive, Journal and Tasks in one Rust process.
  Each service retains its router, connection pool, migrations and settings.
  Drive runs the Notes record implementation with its own schema and app ID.
  The standalone Drive prototype remains buildable but is outside the runtime.
- `prefill-ruy` is the local terminal coding agent (`ruy`) and its evaluation
  workspace. Run `cargo run -p ruy -- ...` from the workspace root or `cargo run`
  inside `prefill-ruy/`. Its full plan is in `prefill-ruy/RUST_CODING_AGENT_PLAN.md`.
- `prefill-notes/apps/notes-web/src/suite` owns Drive, Docs and Sheets. The web
  image serves the original three app builds and their three landing pages.
  Cross-app navigation retains the existing session and vault handoff.
- `prefill-home` and `prefill-learn` retain their own npm locks and Worker
  configuration. Monitoring and backups remain under `prefill-ops` and the
  product deployment directories.
- The root [deployment notes](deploy/README.md) supersede old product Docker
  build and release instructions. The original release configurations are
  historical references. Their standalone build contexts no longer contain
  the workspace locks. Use the original repos for existing releases.
