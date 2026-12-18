// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import cloudflare from '@astrojs/cloudflare';
import mdx from '@astrojs/mdx';
import preact from '@astrojs/preact';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { codeFrame } from './src/lib/code-frame.mjs';

const PREACT_DEPS = ['preact', 'preact/hooks', 'preact/jsx-runtime', 'preact/devtools', 'preact/debug'];

// prefill learn is served at prefill.here/learn. Everything in src/ goes through withBase()
// (src/lib/paths.ts), so moving it to another path or its own host means changing this one line.
const base = '/learn';

// Every page is prerendered to static HTML and served from Workers Static
// Assets. The Cloudflare adapter stays so a route can opt into on-demand
// rendering later with `export const prerender = false`.
export default defineConfig({
  // Served at prefill.here/learn. `site` is the origin for canonical and Open Graph URLs; `base`
  // is the path prefix every link, asset and search result is built under.
  site: 'https://prefill.here',
  base,
  // URLs from the old course/library layout. Nothing was published under
  // them, so the index routes are enough.
  redirects: {
    '/subjects': `${base}/`,
    '/courses': `${base}/`,
    '/library': `${base}/`,
    '/concepts': `${base}/`,
    '/labs': `${base}/`,
    '/widgets': `${base}/`,
    '/graph': `${base}/`,
    '/review': `${base}/`,
    '/updates': `${base}/`,
    '/bibliography': `${base}/papers/`,
    '/search': `${base}/`,
    '/notes': `${base}/`,
    '/projects': `${base}/`,
    '/paths': `${base}/`,
  },
  // `compile` optimizes images at build time, and sessions are off, so the
  // Worker needs no KV namespace or Images binding.
  adapter: cloudflare({ imageService: 'compile' }),
  session: false,
  // Preact is kept for interactive figures inside lessons (a `.tsx`
  // component with `client:visible`).
  integrations: [mdx(), preact()],
  vite: {
    // In dev, Workers' module runner can load a second copy of preact for
    // preact/hooks, which breaks hooks during SSR ("reading '__H'").
    resolve: { dedupe: ['preact', 'preact/hooks', 'preact/compat'] },
    optimizeDeps: { include: PREACT_DEPS },
    environments: { ssr: { optimizeDeps: { include: PREACT_DEPS } } },
  },
  markdown: {
    // Light and dark token sets; global.css picks one with [data-theme].
    shikiConfig: {
      themes: { light: 'github-light-high-contrast', dark: 'github-dark' },
      defaultColor: false,
      // Wraps every code block in a frame with its file name or language
      // and a Copy button. ```rust title="src/main.rs"
      transformers: [codeFrame()],
    },
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeKatex],
    }),
  },
});
