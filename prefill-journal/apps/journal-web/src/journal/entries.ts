import type { Entry, Journal, Page } from "./types.ts";
import { dayToDate, localDay } from "./look.ts";

/** Moving and copying never replace another day's writing. */
export function destinationError(journal: Entry<Journal> | undefined, day: string, today: string, pages: Entry<Page>[], moving?: string) {
  if (!journal || journal.data.shelved || journal.data.trashed) return "Choose a journal on your desk.";
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || localDay(dayToDate(day)) !== day || day > today) return "Choose today or a previous date.";
  const days = new Set(pages.filter((p) => p.id !== moving && !p.data.trashed && p.data.journal === journal.id).map((p) => p.data.day));
  if (days.has(day)) return "There’s already an entry here. Choose another day or journal.";
  if (journal.data.pages && days.size >= journal.data.pages) return "This volume is full. Choose another journal.";
  return "";
}
export function entryText(p: Page, filename: (id: string) => string) {
  return [p.body, ...(p.prints ?? []).flatMap((x) => [x.caption, filename(x.file)])].filter(Boolean).join(" ");
}
