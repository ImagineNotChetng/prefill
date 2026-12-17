# prefill.here

The home page for prefill, at **https://prefill.here**. prefill makes everyday apps the server can't read, all on one prefill account:

- [Notes](https://prefill.here/notes/): pages, drawings and PDFs, end-to-end encrypted ([source](https://github.com/sahil0x01/prefill-notes)).
- [Journal](https://prefill.here/journal/): journals that feel like paper ([source](https://github.com/sahil0x01/prefill-journal)).
- [Tasks](https://prefill.here/tasks/): lists, boards and a calendar ([source](https://github.com/sahil0x01/prefill-tasks)).
- [Drive](https://prefill.here/drive/): encrypted files, folders and attachments across every app ([source](https://github.com/sahil0x01/prefill-drive)).
- [Docs](https://prefill.here/docs/): encrypted documents with inline attachments, DOCX/Markdown/PDF export and read-only sharing ([source](https://github.com/sahil0x01/prefill-docs)).
- [Sheets](https://prefill.here/sheets/): encrypted spreadsheets with formulas and CSV/XLSX import and export ([source](https://github.com/sahil0x01/prefill-sheets)).

One prefill account and one plan cover every app ([source](https://github.com/sahil0x01/prefill-accounts)). The page's Sign in and Create account links open Notes, the app that's live; the same account then opens the others.

prefill also learns AI in public: [Learn](https://prefill.here/learn/) ([source](https://github.com/sahil0x01/prefill-learn)) and [Code](https://code.prefill.here), an open-source cloud coding agent ([source](https://github.com/sahil0x01/code)).

Plain HTML, CSS and one small script in `public/`, no build step. The single 42-second hero tour in `public/media/unified-hero.mp4` (poster, plus stills for the app explorer in `public/media/apps/`) is recorded from one continuous pass through Home and all six apps using the new icon rail, then edited with `../dev/demo-video` (`record-unified.mjs` and the `unified-hero` Remotion composition). `og.png` comes from the `og-unified` composition. Served as static assets by a Cloudflare Worker (`prefill-home`). The same Worker routes `prefill.here/notes`, `/journal`, `/tasks`, `/drive`, `/docs` and `/sheets` to the prefill VPS (`worker.js`), while `prefill.here/learn` belongs to the `prefill-learn` Worker; the old `learn.prefill.here` hostname redirects to `/learn/`. It uses the same paper-and-ink palette and pixel app rail as the prefill apps, set in Geist and Geist Mono with pixel corners and hard shadows. The rail glyphs are a custom 24px, 1px-stroke pixel set shared with the apps (`AppRail.tsx` in prefill-notes, prefill-journal and prefill-tasks); `dev/demo-video/src/rail-icons.json` mirrors them for the OG card.

```bash
npm install      # once
npm run dev      # http://localhost:8787
npm run deploy   # upload to Cloudflare (run `npx wrangler login` once first)
```

Fonts (Geist and Geist Mono) are self-hosted from `public/fonts/` under the SIL Open Font License.

Code is [MIT](LICENSE).
