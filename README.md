# Prefill

Prefill is a suite of productivity apps and a local coding agent in one workspace:
Notes, Journal, Tasks, Drive, Docs, Sheets, Accounts, and Ruy.

[![Watch the one-minute Prefill tour](prefill-home/public/media/unified-hero-poster.jpg)](.github/media/prefill-16x9.mp4?raw=true)

https://github.com/user-attachments/assets/c80888f9-e23d-40de-a673-c6b1af5023f8

## Requirements

- Rust stable
- Node 24+ and pnpm 12.21.0
- Docker Desktop (for the local suite)

## Quick start

```sh
pnpm install --frozen-lockfile
pnpm dev
```

This builds the API and web apps, starts a Postgres 17 container, and serves the
suite at [http://127.0.0.1:19405/drive/signup](http://127.0.0.1:19405/drive/signup).
The preview uses disposable local data and never loads product environment files.

Stop the server with Ctrl-C. Stop the database container with:

```sh
docker stop prefill-monorepo-preview-19405
```

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Build and start the local suite preview |
| `pnpm test` | Run web and suite tests |
| `pnpm test:api` | Run Rust workspace tests |
| `pnpm test:browser` | Run browser checks |
| `pnpm build` | Build static web apps into `dist/` |
| `pnpm build:api` | Build the unified API |
| `pnpm preview` | Run the local suite preview |
| `cargo run -p ruy` | Start the Ruy coding agent |
| `cargo run -p ruy -- eval run --suite dev` | Run Ruy's dev eval suite |
| `python3 prefill-ruy/evals/smoke/run.py` | Run Ruy's offline e2e checks |

## Products

| Path | Description |
| --- | --- |
| `prefill-api` | Unified Rust API for Accounts, Notes, Drive, Journal and Tasks |
| `prefill-accounts` | Accounts API service |
| `prefill-notes` | Notes app/API; its shared suite also hosts Drive, Docs and Sheets |
| `prefill-journal` | Journal app and API |
| `prefill-tasks` | Tasks app and API |
| `prefill-drive` | Drive API and product notes |
| `prefill-docs`, `prefill-sheets` | Docs and Sheets product notes; clients live in the shared suite |
| `prefill-home`, `prefill-learn` | Home and Learn sites (own npm/Worker setup) |
| `prefill-ops` | Operations, backups, local suite and browser checks |
| `prefill-ruy` | Ruy terminal coding agent (`ruy`) and its evals |

## Docs

- [Deployment notes](deploy/README.md)
