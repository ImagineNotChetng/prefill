import type { Entry, Notebook, Page } from "./types";

/**
 * The sidebar is a tree: folders (notebook records) nest through `parent`, and pages sit in a
 * folder, or at the top level when their `notebook` isn't a folder (an empty string, or a
 * folder that no longer exists). Nothing is stored beyond those two fields.
 */
export const ROOT = "";

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const byName = (a: string, b: string) => collator.compare(a, b);

export type Folder = Entry<Notebook>;

/** A folder's parent, or null for top level (also when the parent was deleted). */
export function parentOf(folder: Folder, ids: Set<string>): string | null {
  const p = folder.data.parent ?? null;
  return p && p !== folder.id && ids.has(p) ? p : null;
}

export function childFolders(folders: Folder[], parent: string | null): Folder[] {
  const ids = new Set(folders.map((f) => f.id));
  return folders.filter((f) => parentOf(f, ids) === parent).sort((a, b) => byName(a.data.name, b.data.name));
}

export function childPages(pages: Entry<Page>[], folders: Folder[], parent: string | null): Entry<Page>[] {
  const ids = new Set(folders.map((f) => f.id));
  return pages
    .filter((p) => (ids.has(p.data.notebook) ? p.data.notebook : null) === parent)
    .sort((a, b) => byName(a.data.title || "Untitled", b.data.title || "Untitled"));
}

/** Every folder id below `id` (not including it). Safe against cycles in bad data. */
export function descendants(folders: Folder[], id: string): Set<string> {
  const ids = new Set(folders.map((f) => f.id));
  const out = new Set<string>();
  const walk = (parent: string) => {
    for (const f of folders) {
      if (parentOf(f, ids) === parent && !out.has(f.id) && f.id !== id) {
        out.add(f.id);
        walk(f.id);
      }
    }
  };
  walk(id);
  return out;
}

/** A folder can go anywhere except into itself or something inside it. */
export function canMoveFolder(folders: Folder[], id: string, target: string | null): boolean {
  if (target === null) return true;
  return target !== id && !descendants(folders, id).has(target);
}

/** The folders from the top down to `id`, for a breadcrumb. */
export function pathOf(folders: Folder[], id: string): Folder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: Folder[] = [];
  const seen = new Set<string>();
  for (let cur = byId.get(id); cur && !seen.has(cur.id); cur = cur.data.parent ? byId.get(cur.data.parent) : undefined) {
    seen.add(cur.id);
    path.unshift(cur);
  }
  return path;
}

/** Everything that goes when a folder is deleted: its folders and the pages inside any of them. */
export function subtree(folders: Folder[], pages: Entry<Page>[], id: string): { folderIds: string[]; pageIds: string[] } {
  const folderIds = [id, ...descendants(folders, id)];
  const set = new Set(folderIds);
  return { folderIds, pageIds: pages.filter((p) => set.has(p.data.notebook)).map((p) => p.id) };
}

export const retention = 30 * 86400000;
export function trashGroups(records: Entry<Notebook | Page>[]) {
  const groups = new Map<string, { id: string; at: number; name: string; ids: string[] }>();
  for (const { id, data } of records) {
    const mark = data.trash;
    if (!mark) continue;
    const group = groups.get(mark.group) ?? { id: mark.group, at: mark.at, name: mark.name, ids: [] };
    group.ids.push(id);
    groups.set(group.id, group);
  }
  return [...groups.values()].sort((a, b) => b.at - a.at);
}
