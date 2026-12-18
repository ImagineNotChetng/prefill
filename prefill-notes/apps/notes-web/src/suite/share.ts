import type { JSONContent } from "@tiptap/react";
import { bytes, isFile, type Item } from "./storage";
import type { Tab } from "./grid";

/** A view-only snapshot stored encrypted under a share key. */
export type SharedAttachment = { name: string; mime: string; size: number; data: string };
export type SharePayload =
  | { kind: "docs"; name: string; document?: JSONContent; body?: string; updated?: number; attachments?: Record<string, SharedAttachment> }
  | { kind: "sheets"; name: string; ironcalc?: string; tabs?: Tab[]; updated?: number }
  | { kind: "file"; name: string; mime: string; size: number; data: string; updated?: number };

/** Shared Drive files are carried in the encrypted share record; keep them to a sane size. */
export const MAX_SHARE_FILE_BYTES = 25 * 1024 * 1024;
const MAX_SHARE_ATTACHMENT_BYTES = 20 * 1024 * 1024;

/** Ids of inline attachment nodes in a Docs document, in document order. */
export function attachmentIds(doc: JSONContent | undefined): string[] {
  const out: string[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === "attachment" && typeof node.attrs?.id === "string" && node.attrs.id) out.push(node.attrs.id);
    node.content?.forEach(walk);
  };
  if (doc) walk(doc);
  return [...new Set(out)];
}

export function bytesToBase64(input: Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  return btoa(chunks.join(""));
}

export function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Build the current read-only snapshot for a Drive/Docs/Sheets item. */
export async function buildSharePayload(item: Item, items: Item[] = []): Promise<SharePayload> {
  const d = item.data;
  const updated = d.updated ?? d.created;
  if (d.type === "docs") {
    const attachments: Record<string, SharedAttachment> = {};
    let total = 0;
    for (const id of attachmentIds(d.document)) {
      const found = items.find((i) => i.id === id);
      if (!found || !isFile(found) || found.data.driveTrash) continue;
      const raw = await bytes(found);
      total += raw.length;
      if (total > MAX_SHARE_ATTACHMENT_BYTES) {
        throw new Error("Attachments make this document too large to share as a view-only link. Remove or shrink them and try again.");
      }
      attachments[id] = {
        name: found.data.name || "Attachment",
        mime: found.data.mime || "",
        size: raw.length,
        data: bytesToBase64(raw as Uint8Array),
      };
    }
    return {
      kind: "docs",
      name: d.name || "Untitled document",
      document: d.document,
      body: d.body,
      updated,
      ...(Object.keys(attachments).length ? { attachments } : {}),
    };
  }
  if (d.type === "sheets") return { kind: "sheets", name: d.name || "Untitled spreadsheet", ironcalc: d.ironcalc, tabs: d.tabs, updated };
  if (isFile(item)) {
    if ((d.size ?? 0) > MAX_SHARE_FILE_BYTES) throw new Error("Files up to 25 MB can be shared as view-only links.");
    const raw = await bytes(item);
    return {
      kind: "file",
      name: d.name || "Untitled file",
      mime: d.mime || "",
      size: raw.length,
      data: bytesToBase64(raw as Uint8Array),
      updated,
    };
  }
  throw new Error("Folders can't be shared yet. Open a file, document or sheet to share it.");
}

/** The URL to copy. Public links carry the share key after # so the server never sees it. */
export function shareUrl(base: string, token: string, publicMode: boolean, key: string): string {
  const path = `${base.replace(/\/+$/, "")}/s/${token}`;
  return `${location.origin}${path}${publicMode && key ? "#k=" + key : ""}`;
}
