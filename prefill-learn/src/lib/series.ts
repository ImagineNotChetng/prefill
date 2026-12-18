import { getCollection, type CollectionEntry } from 'astro:content';

/** Drafts render in `npm run dev`, or in a build with SHOW_DRAFTS=1. */
export const SHOW_DRAFTS =
  import.meta.env.DEV ||
  import.meta.env.SHOW_DRAFTS === '1' ||
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.SHOW_DRAFTS === '1';

export type SeriesEntry = CollectionEntry<'series'>;
export type LessonEntry = CollectionEntry<'lessons'>;
export type PartData = SeriesEntry['data']['parts'][number];

export interface LessonView {
  entry: LessonEntry;
  /** Global lesson key, e.g. `inference-engine/load-weights`. Used for progress. */
  key: string;
  series: string;
  slug: string;
  url: string;
  /** 1-based position in the series. */
  n: number;
  part: PartView;
  data: LessonEntry['data'];
}

export interface PartView extends PartData {
  /** 1-based position in the series. */
  n: number;
  lessons: LessonView[];
  minutes: number;
}

export interface SeriesView {
  id: string;
  url: string;
  entry: SeriesEntry;
  data: SeriesEntry['data'];
  parts: PartView[];
  lessons: LessonView[];
  minutes: number;
}

export const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** `inference-engine/003-load-weights` -> { series, slug: 'load-weights' } */
function splitId(id: string) {
  const [series, ...rest] = id.split('/');
  const file = rest.join('/');
  if (!series || !file) throw new Error(`Lesson "${id}" must live in src/content/lessons/<series>/`);
  const slug = file.replace(/^\d+[-_.]?/, '');
  return { series, file, slug: slug || file };
}

let cache: Promise<SeriesView[]> | undefined;

export function allSeries(): Promise<SeriesView[]> {
  cache ??= build();
  return cache;
}

export async function getSeries(id: string) {
  return (await allSeries()).find((s) => s.id === id);
}

async function build(): Promise<SeriesView[]> {
  const series = (await getCollection('series')).filter((s) => SHOW_DRAFTS || !s.data.draft);
  const lessons = (await getCollection('lessons')).filter((l) => SHOW_DRAFTS || !l.data.draft);

  const views = series.map((entry): SeriesView => {
    const parts: PartView[] = entry.data.parts.map((p, i) => ({ ...p, n: i + 1, lessons: [], minutes: 0 }));
    const byPart = new Map(parts.map((p) => [p.id, p]));
    const mine = lessons
      .map((l) => ({ l, ...splitId(l.id) }))
      .filter((x) => x.series === entry.id);

    const slugs = new Set<string>();
    for (const x of mine) {
      if (!byPart.has(x.l.data.part)) {
        throw new Error(
          `Lesson "${x.l.id}" has part "${x.l.data.part}", which is not in src/content/series/${entry.id}.yaml. ` +
            `Parts: ${parts.map((p) => p.id).join(', ')}`,
        );
      }
      if (slugs.has(x.slug)) throw new Error(`Two lessons in "${entry.id}" have the URL /${entry.id}/${x.slug}/`);
      slugs.add(x.slug);
    }

    // Order: part order first, then file name inside the part.
    mine.sort((a, b) => byPart.get(a.l.data.part)!.n - byPart.get(b.l.data.part)!.n || a.file.localeCompare(b.file));

    const flat = mine.map((x, i): LessonView => {
      const part = byPart.get(x.l.data.part)!;
      const view: LessonView = {
        entry: x.l,
        key: `${entry.id}/${x.slug}`,
        series: entry.id,
        slug: x.slug,
        url: `/${entry.id}/${x.slug}/`,
        n: i + 1,
        part,
        data: x.l.data,
      };
      part.lessons.push(view);
      part.minutes += x.l.data.minutes ?? 0;
      return view;
    });

    return {
      id: entry.id,
      url: `/${entry.id}/`,
      entry,
      data: entry.data,
      parts,
      lessons: flat,
      minutes: parts.reduce((t, p) => t + p.minutes, 0),
    };
  });

  return views.sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
}

export function formatMinutes(m: number) {
  if (!m) return '';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
