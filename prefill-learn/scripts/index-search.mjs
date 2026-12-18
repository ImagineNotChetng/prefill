// Build the full-text index. Pagefind fails on a site with nothing to index, so skip it until
// there is a published lesson or glossary term.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

// Astro's `base: '/learn'` puts the built site under dist/client/learn.
const site = ['dist/client/learn', 'dist/client'].find((dir) => existsSync(`${dir}/search-index.json`)) ?? 'dist/client/learn';
const lessons = JSON.parse(readFileSync(`${site}/search-index.json`, 'utf8'));
if (lessons.length) execFileSync('pagefind', ['--site', site], { stdio: 'inherit' });
else console.log('Nothing published yet: skipping the search index.');
