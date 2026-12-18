import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * A series is one long, hands-on build: an ordered list of parts, each with
 * its lessons. One YAML file per series in src/content/series/. The file
 * name is the series id and its URL: inference-engine.yaml -> /inference-engine/.
 */
const series = defineCollection({
  loader: glob({ pattern: '*.{yaml,yml}', base: './src/content/series' }),
  schema: z.object({
    title: z.string(),
    /** One line under the title. */
    tagline: z.string(),
    /** Two or three sentences for the series home and the site home. */
    summary: z.string(),
    /** What exists when the series is done. Shown as the finish line. */
    finish: z.string(),
    /** What a reader needs before lesson 1. */
    needs: z.array(z.string()).default([]),
    /** Tags shown as chips, e.g. Rust, CUDA. */
    stack: z.array(z.string()).default([]),
    status: z.enum(['planned', 'writing', 'complete']).default('writing'),
    /** Where the finished code lives, if public. */
    repo: z.url().optional(),
    /** Order on the site home. */
    order: z.number().default(1),
    parts: z
      .array(
        z.object({
          /** Lessons point at a part by this id. */
          id: z.string(),
          title: z.string(),
          summary: z.string(),
          /** What runs at the end of the part. */
          milestone: z.string().optional(),
        }),
      )
      .min(1),
    draft: z.boolean().default(false),
  }),
});

const paper = z.object({
  title: z.string(),
  authors: z.string().optional(),
  year: z.number().int().optional(),
  url: z.url(),
  /** Why read it now, or which section matters. */
  note: z.string().optional(),
});

/**
 * One lesson = one MDX file: src/content/lessons/<series>/<NNN>-<slug>.mdx.
 * The number prefix only orders files in the folder; the URL is
 * /<series>/<slug>/ and the lesson number shown on the site is its position
 * in the series, so lessons can be inserted without renaming anything.
 */
const lessons = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/lessons' }),
  schema: z.object({
    title: z.string(),
    /** One sentence, shown in lists and search. */
    summary: z.string(),
    /** A part id from the series file. */
    part: z.string(),
    /** What the reader can do after the lesson. */
    goal: z.string().optional(),
    /** What runs at the end: the hands-on output. */
    build: z.string().optional(),
    minutes: z.number().int().positive().optional(),
    /** Glossary terms this lesson introduces, by file name in src/content/glossary/. Shown as chips. */
    terms: z.array(reference('glossary')).default([]),
    /** Papers and posts to read with this lesson. Collected on /papers/. */
    papers: z.array(paper).default([]),
    /** The code at the end of this lesson (a tag, branch or commit URL). */
    code: z.url().optional(),
    date: z.coerce.date().optional(),
    updated: z.coerce.date().optional(),
    /** Drafts show in `npm run dev` and are left out of the build. */
    draft: z.boolean().default(false),
  }),
});

/**
 * One term = one file: src/content/glossary/<id>.md. The file name is the
 * term's URL: kv-cache.md -> /glossary/kv-cache/. The lessons that teach a
 * term are found from their `terms`, so a term never lists its lessons.
 */
const glossary = defineCollection({
  loader: glob({ pattern: '*.{md,mdx}', base: './src/content/glossary' }),
  schema: z.object({
    /** The term as it is written in prose, e.g. KV cache. */
    term: z.string(),
    /** One-line definition: the glossary list, hover text and search. */
    short: z.string(),
    /** Other names and spellings, e.g. time to first token for TTFT. Searched, and shown on the term's page. */
    aliases: z.array(z.string()).default([]),
    /** Related terms, by file name. */
    see: z.array(reference('glossary')).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { series, lessons, glossary };
