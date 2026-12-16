import { markdown } from "./Docs";
import { safeName, saveAll, unique, type Item as Output } from "../download";
import { bytes, isFile, type Item } from "./storage";

export async function exportFolder(items: Item[], folder: string, progress: (s: string) => void) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const entries: Output[] = [],
    taken = new Set<string>(),
    included = new Set<string>(),
    references = new Set<string>();
  async function add(i: Item, path: string) {
    if (included.has(i.id) || i.data.driveTrash) return;
    included.add(i.id);
    const d = i.data;
    const date = new Date(d.updated ?? d.created);
    const text = (filename: string, content: () => string) =>
      entries.push({ name: unique(filename, taken), date, load: async () => new TextEncoder().encode(content()) });
    if (isFile(i)) {
      entries.push({ name: unique(path, taken), date, load: () => bytes(i) });
      return;
    }
    for (const id of d.links ?? []) references.add(id);
    if (d.type === "docs") text(path + ".md", () => markdown(d));
    if (d.type === "sheets") {
      const book = await (await import("./workbook")).exportWorkbook(d);
      entries.push({ name: unique(path + ".xlsx", taken), date, load: async () => book.xlsx });
      for (const tab of book.sheets) text(path + "/" + safeName(tab.name) + ".csv", () => tab.csv);
      if (d.tabs) text(path + "/workbook.json", () => JSON.stringify(d.tabs));
    }
  }
  for (const i of items) {
    if (i.data.type === "folder" || i.data.driveTrash) continue;
    const path = [safeName(i.data.name)];
    let id = i.data.parent;
    const visited = new Set<string>();
    while (id && id !== folder && !visited.has(id)) {
      visited.add(id);
      const parent = byId.get(id);
      if (!parent) break;
      path.unshift(safeName(parent.data.name));
      id = parent.data.parent;
    }
    if (!folder || id === folder) await add(i, path.join("/"));
  }
  for (const id of references) {
    const item = byId.get(id);
    if (item && isFile(item)) await add(item, "Attachments/" + safeName(item.data.name));
  }
  if (!entries.length) throw Error("Nothing to export here.");
  const title = safeName(byId.get(folder)?.data.name ?? "prefill Drive");
  const out = await saveAll(entries, title, (done, total) => progress("Exporting " + done + " / " + total));
  progress(out.cancelled ? "" : "Exported " + out.saved + (out.failed ? " · " + out.failed + " failed" : ""));
}
