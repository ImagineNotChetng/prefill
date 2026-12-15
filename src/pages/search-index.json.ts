import type { APIRoute } from 'astro';
import { render } from 'astro:content';
import { allSeries } from '../lib/series';
import { allTerms, termsOf } from '../lib/glossary';
import { withBase } from '../lib/paths';

/**
 * Every lesson and glossary term with its title, summary and headings: the palette's list,
 * and its search before Pagefind has an index. Lessons come first, in series order.
 */
export const GET: APIRoute = async () => {
  const series = await allSeries();
  const lessons = await Promise.all(
    series.flatMap((s) =>
      s.lessons.map(async (l) => ({
        kind: 'lesson',
        url: withBase(l.url),
        title: l.data.title,
        summary: l.data.summary,
        meta: `${s.data.title} · ${l.n}`,
        keywords: [l.part.title, ...(await termsOf(l)).map((t) => t.data.term)],
        headings: (await render(l.entry)).headings.filter((h) => h.depth < 4).map((h) => ({ text: h.text, slug: h.slug })),
      })),
    ),
  );
  const terms = (await allTerms()).map((t) => ({
    kind: 'term',
    url: withBase(t.url),
    title: t.data.term,
    summary: t.data.short,
    meta: 'glossary',
    keywords: t.data.aliases,
    headings: [],
  }));
  return Response.json([...lessons, ...terms]);
};
