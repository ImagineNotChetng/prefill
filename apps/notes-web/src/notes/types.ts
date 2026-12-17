/** What goes inside an encrypted record. The server never sees any of this. */
type TrashMark = { group: string; at: number; name: string };
export type Notebook = {
  type: "notebook";
  trash?: TrashMark;
  name: string;
  /** Index into the cover patterns. */
  cover: number;
  created: number;
  /** The folder this one sits in; absent or null means top level. */
  parent?: string | null;
  /** Optional folder colour, or a pixel-art icon/emoji name. */
  color?: string;
};

export type Page = {
  type: "page";
  trash?: TrashMark;
  starred?: boolean;
  notebook: string;
  title: string;
  /** The text (markdown), or for a canvas the drawing as JSON. */
  body: string;
  /** Absent for text pages. A PDF page keeps `{file, anns}` as JSON in `body`. */
  kind?: "canvas" | "pdf";
  created: number;
  updated: number;
  /** A pixel-art page icon from the built-in set. */
  icon?: string;
  /** Personal stationery: paper pattern and typeface for a text page. */
  paper?: "plain" | "dotted" | "ruled" | "grid";
  font?: "sans" | "serif" | "mono" | "hand";
};

/** The pixels of an image on a drawing: its own record so a drawing itself stays small. */
/** A drawing's picture: its pixels as a data URL in `data`, or (`ext`) in object storage with `data` empty. */
export type Picture = { type: "image"; data: string; ext?: boolean; mime?: string; created: number };

/** Any file the person added: a PDF, a video, a picture for a text page. Its bytes are base64 here. */
/** `data` is the base64 bytes, or empty when `ext` says they are encrypted in object storage under this record's id. */
export type FileRec = { fromDrive?:string; type: "file"; name: string; mime: string; size: number; data: string; ext?: boolean; created: number };

export type Content = Notebook | Page | Picture | FileRec;

/** A decrypted record plus the version the server last confirmed. */
export type Entry<T extends Content = Content> = { id: string; version: number; data: T };

export const isNotebook = (e: Entry): e is Entry<Notebook> => e.data.type === "notebook";
export const isPage = (e: Entry): e is Entry<Page> => e.data.type === "page";

export const isFile = (e: Entry): e is Entry<FileRec> => e.data.type === "file";
export const isPicture = (e: Entry): e is Entry<Picture> => e.data.type === "image";

export function isContent(value: unknown): value is Content {
  const v = value as Content | null;
  if (!v || typeof v !== "object") return false;
  if (v.type === "notebook") return typeof v.name === "string";
  if (v.type === "page") return typeof v.notebook === "string" && typeof v.title === "string" && typeof v.body === "string";
  if (v.type === "file") return typeof v.name === "string" && typeof v.mime === "string" && typeof v.data === "string";
  if (v.type === "image") return typeof v.data === "string" && (v.ext === true || v.data.startsWith("data:image/"));
  return false;
}
