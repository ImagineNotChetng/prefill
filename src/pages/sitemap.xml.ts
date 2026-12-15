import type { APIRoute } from 'astro';
import { allSeries } from '../lib/series';
import { allTerms } from '../lib/glossary';
import { withBase } from '../lib/paths';

export const GET: APIRoute = async ({ site }) => {
  const series = await allSeries();
  const terms = await allTerms();
  const lessons = series.flatMap((s) => s.lessons);
  // Empty listings are left out, and marked noindex on the page itself.
  const pages: { path: string; updated?: Date }[] = [
    { path: '/' },
    ...series.map((s) => ({ path: s.url })),
    ...lessons.map((l) => ({ path: l.url, updated: l.data.updated ?? l.data.date })),
    ...(terms.length ? [{ path: '/glossary/' }] : []),
    ...terms.map((t) => ({ path: t.url })),
    ...(lessons.some((l) => l.data.papers.length) ? [{ path: '/papers/' }] : []),
  ];
  const urls = pages
    .map(({ path, updated }) => `  <url><loc>${new URL(withBase(path), site)}</loc>${updated ? `<lastmod>${updated.toISOString().slice(0, 10)}</lastmod>` : ''}</url>`)
    .join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
