import type { APIRoute } from 'astro';
import { allSeries, pad } from '../lib/series';
import { allTerms } from '../lib/glossary';
import { withBase } from '../lib/paths';

export const GET: APIRoute = async ({ site }) => {
  const base = new URL(withBase('/'), site ?? new URL('https://prefill.here')).href;
  const series = await allSeries();
  const lines = [
    '# prefill learn',
    '',
    '> Long, hands-on series about AI, written by hand. Each lesson builds one thing. Writing is CC BY 4.0, code is MIT.',
    '',
  ];
  for (const s of series) {
    lines.push(`## ${s.data.title}`, '', `${base}${s.id}/ — ${s.data.tagline} Finish line: ${s.data.finish}`, '');
    for (const p of s.parts) {
      lines.push(`### Part ${p.n}: ${p.title}`, '', p.summary, '');
      if (!p.lessons.length) lines.push('- No lessons published yet.');
      for (const l of p.lessons) lines.push(`- ${pad(l.n, 3)} ${l.data.title}: ${base}${l.url.slice(1)} — ${l.data.summary}`);
      lines.push('');
    }
  }
  const terms = await allTerms();
  if (terms.length) {
    lines.push('## Glossary', '');
    for (const t of terms) lines.push(`- ${t.data.term}: ${base}${t.url.slice(1)} — ${t.data.short}`);
    lines.push('');
  }
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
