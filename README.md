# prefill learn

A place for long, hands-on series. Everything on it is written by hand.

Live at **https://prefill.here/learn/**. Built with Astro, MDX, KaTeX and Pagefind, served as static
files from a Cloudflare Worker. `base: '/learn'` in `astro.config.mjs` puts every page, asset and
search URL under `/learn`; use `withBase()` from `src/lib/paths.ts` for in-site links and assets. It looks and works like prefill Notes: a sidebar, a command palette
and a narrow reading column.

```bash
npm install      # once
npm run dev      # http://localhost:4321, reloads as you edit, shows drafts
npm run build    # checks front matter, builds the site and the search index
npm run preview  # builds, then serves the production output locally
npm run deploy   # build + upload to Cloudflare (run `npx wrangler login` once first)
```

To see drafts in a production build: `SHOW_DRAFTS=1 npm run build`.

---

## The model: series, parts, lessons, glossary

```
Series   src/content/series/<series>.yaml             /<series>/
└── Part     (listed in the series file)              /<series>/#part-<id>
    └── Lesson   src/content/lessons/<series>/012-slug.mdx    /<series>/slug/

Term     src/content/glossary/kv-cache.md             /glossary/kv-cache/
```

- **A series** is one long build with a finish line. Its YAML file has the title, tagline, summary,
  finish line, what a reader needs, and the ordered list of parts.
- **A part** groups lessons and ends with a milestone: what runs at the end of the part.
- **A lesson** is one MDX file. The number in the file name only orders files in the folder; the URL
  drops it, and the lesson number on the site is its position in the series. So you can insert a
  lesson (`012a-...` or renumber files) without breaking any link.

Lessons are ordered by their part (in the series file's order), then by file name.

- **A lesson is an atomic note**: one idea, one thing built, one output. Read in order, the lessons
  are the whole series.
- **A glossary term** is one file with the term and a one-line definition, and optionally a longer
  body. A lesson lists the terms it introduces in `terms`; the term's page lists those lessons, so a
  term never names its lessons itself. Terms are shared by every series.

---

## Writing a lesson

Copy the empty templates and fill them in:

```bash
cp templates/series.yaml src/content/series/my-series.yaml
```

```bash
mkdir -p src/content/lessons/my-series && cp templates/lesson.mdx src/content/lessons/my-series/001-first.mdx
```

A lesson with `draft: true` shows in `npm run dev` and is never published. Remove the line when it is
ready.

### Front matter

| Field | Required | What it does |
|---|---|---|
| `title` | yes | The lesson title. |
| `summary` | yes | One sentence for lists, search and RSS. |
| `part` | yes | A part `id` from the series file. The build fails on an unknown part. |
| `goal` | no | What the reader can do after the lesson. Shown above the lesson. |
| `build` | no | What runs at the end. Shown above the lesson. |
| `minutes` | no | Reading and doing time. Summed per part and per series. |
| `terms` | no | Glossary terms the lesson introduces, by file name: `[kv-cache, ttft]`. Shown as chips that link to the glossary. The build fails on a term with no file. |
| `papers` | no | `title`, `url`, optional `authors`, `year`, `note`. Listed at the end of the lesson and on `/papers/`. |
| `code` | no | A link to the code at the end of the lesson (a tag or commit). |
| `date`, `updated` | no | Shown at the end of the lesson; `date` puts it in RSS. |
| `draft` | no | `true` keeps it out of the published site. |

### Components

Every lesson can use these without importing them:

| Component | Use it for |
|---|---|
| `<Step n={1} title="...">` | A numbered hands-on step. Leave blank lines inside it so Markdown and code fences work. |
| `<Output command="cargo run">` | What the reader should see. Put a ```` ```text ```` fence inside, or pass `text="..."`. |
| `<Callout type="intuition">` | `note`, `intuition`, `maths`, `warning` or `try`, with an optional `title`. |
| `<Figure caption="..." src={img}>` | A diagram. Pass an imported image as `src`, or put an inline `<svg>` inside. `wide` lets it spill past the text column. |
| `<Paper title url authors year>` | A paper to read at this point, with an optional note inside. |
| `<Checkpoint href="...">` | Where the code stands now. |
| `<Term id="kv-cache" />` | A glossary term in running text: a link to its page, with the definition on hover. Put other words inside to change the text: `<Term id="kv-cache">the cache</Term>`. Works in term bodies too. |

Code fences get a frame with a Copy button. Add a file name with `title`, and `output` to show a
fence as terminal output:

````md
```rust title="src/main.rs"
fn main() {}
```

```text output
hello from the engine
```
````

Maths is KaTeX: `$x$` inline, `$$ ... $$` on its own lines.

Images for a lesson can sit next to it, in `src/content/lessons/<series>/images/`, and be imported
at the top of the MDX file: `import attn from './images/attention.png';`.

Interactive figures can be Preact components (`.tsx`) used with `client:visible`.

---

## Writing a glossary term

```bash
cp templates/term.md src/content/glossary/kv-cache.md
```

| Field | Required | What it does |
|---|---|---|
| `term` | yes | The term as it is written in prose: `KV cache`. Sorted A to Z by this. |
| `short` | yes | The one-line definition: the glossary list, hover text on chips and `<Term>`, search. |
| `aliases` | no | Other names, e.g. `[time to first token]` for TTFT. Searched, and shown on the term's page. |
| `see` | no | Related terms, by file name. |
| `draft` | no | `true` keeps it out of the published site. Lessons that list it show it without a link. |

Anything under the front matter is the term's longer explanation, shown on its page. Leave it empty
when the one line is enough.

---

## Reading

- **Search** (`⌘K`, `Ctrl K` or `/`): full text with highlighted matches and links to sections, built by
  Pagefind from lessons and glossary terms. In `npm run dev` there is no index, so it matches
  titles, summaries, terms, aliases and headings from `/search-index.json`.
- **Keys**: `B` shows or hides the contents, `[` and `]` go to the previous and next lesson.
- **Aa**: theme (Auto, Paper, Sepia, Dark, Nord, Terminal), text size and line length.
- **Lessons** have "On this page", a link on every section heading, a reading position line and a
  "Mark as done" button.

Settings and progress stay in the reader's `localStorage`. Nothing is sent anywhere.

## Pages

```
/                         the series and their lessons
/<series>/                finish line, what you need, parts and lessons
/<series>/<lesson>/       a lesson
/glossary/                every term, A to Z
/glossary/<term>/         a term, and the lessons that teach it
/papers/                  every paper the lessons list
/search-index.json        titles and headings, for the search palette
/rss.xml                  new lessons (those with a `date`)
/llms.txt                 a plain-text map of the series for agents
```

Old URLs (`/search`, `/courses`, `/library`, `/notes` and so on) redirect to the home page.

## Design

Paper and ink, the same five colour tokens as Notes, Journal and Tasks; a theme swaps the five and
everything else is mixed from them. Geist for text, Geist Mono for small details, pixel icons drawn
as ASCII grids in `src/lib/sprites.ts`. The shell is in `src/layouts/Base.astro` and
`src/components/Sidebar.astro`, its behaviour in `src/scripts/`, the styles in `src/styles/`.

---

## Deploying

```bash
npx wrangler login   # once
npm run deploy
```

This builds the site and uploads it to the `prefill-learn` Worker, which serves
**prefill.here/learn/** (set in `wrangler.jsonc` under `routes`). `astro.config.mjs` must keep
`base: '/learn'` in step with that route. The build runs `scripts/fix-assets-root.mjs` so the
generated static-assets config points at `dist/client` (Workers Assets resolves `/learn/...`
literally against that directory). To check a deploy without
uploading: `npm run build && npx wrangler deploy --dry-run`.

---

## License

- **Writing** (everything in `src/content/`) is [CC BY 4.0](LICENSE-CONTENT). Anyone can reuse it,
  even commercially, as long as they credit prefill.
- **Code** (everything else) is [MIT](LICENSE).

By opening a pull request, you agree your contribution is released under the same licenses.
