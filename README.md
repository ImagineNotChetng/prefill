# prefill Docs

Write and export encrypted documents with Tiptap.

The product source lives in `src/`. The web client shares sign-in, the encryption vault, the theme and the file model with [prefill-notes](https://github.com/sahil0x01/prefill-notes). Drive uses a separate instance of the encrypted records API. Docs and Sheets use that same Drive service.

## Development

Use Node 24+, pnpm 12, Git and tar on macOS or Linux.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
```

Open [/docs/](http://localhost:5185/docs/). The dev proxy expects Accounts on port 8090, Drive on 8084 and Notes on 8080. Journal, Tasks, Notes, Drive and Sheets use their dev servers on 5182, 5183, 5181, 5184 and 5186; run them all to switch apps without leaving the single origin.

`platform.mjs` extracts the pinned shared web source from a sibling checkout or fetches the commit from GitHub on first use. Product files in `src/` replace the corresponding suite modules at build time. Edit those files directly. The generated `.platform/` directory is disposable. The production output is `dist/`, served under `/docs/` with the API proxied separately.

The combined suite deployment uses the snapshot in `prefill-notes/apps/notes-web/src/suite/`. Update that snapshot when releasing changes to this product.
