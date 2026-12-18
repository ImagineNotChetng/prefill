import { getCollection, type CollectionEntry } from 'astro:content';
import { allSeries, SHOW_DRAFTS, type LessonView } from './series';

export type TermEntry = CollectionEntry<'glossary'>;

export interface TermView {
  id: string;
  url: string;
  entry: TermEntry;
  data: TermEntry['data'];
  /** Lessons that list this term in `terms`, in series order. The first one introduces it. */
  lessons: LessonView[];
  see: TermView[];
}

let cache: Promise<Map<string, TermView>> | undefined;

/** Every published term by id. */
export function glossary(): Promise<Map<string, TermView>> {
  cache ??= build();
  return cache;
}

/** Terms sorted A–Z by how they are written, ignoring case. */
export async function allTerms() {
  return [...(await glossary()).values()].sort((a, b) => a.data.term.localeCompare(b.data.term, 'en', { sensitivity: 'base' }));
}

/** The published terms a lesson introduces, in the order it lists them. A draft term is left out. */
export async function termsOf(l: LessonView) {
  const map = await glossary();
  return l.data.terms.map((t) => map.get(t.id)).filter((t): t is TermView => !!t);
}

/** The letter a term is filed under: A–Z, or # for anything else. */
export const letterOf = (t: TermView) => {
  const c = t.data.term.trim()[0]?.toUpperCase() ?? '#';
  return /[A-Z]/.test(c) ? c : '#';
};

async function build() {
  const entries = (await getCollection('glossary')).filter((t) => SHOW_DRAFTS || !t.data.draft);
  const map = new Map<string, TermView>(
    entries.map((entry) => [entry.id, { id: entry.id, url: `/glossary/${entry.id}/`, entry, data: entry.data, lessons: [], see: [] }]),
  );
  for (const t of map.values()) t.see = t.data.see.map((r) => map.get(r.id)).filter((x): x is TermView => !!x && x !== t);
  for (const s of await allSeries()) {
    for (const l of s.lessons) for (const r of l.data.terms) map.get(r.id)?.lessons.push(l);
  }
  return map;
}
