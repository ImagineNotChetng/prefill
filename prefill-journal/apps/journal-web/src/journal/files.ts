import {driveBytes} from "../DrivePicker";
import * as Comlink from "comlink";
import { api, ApiError } from "../api";
import { vault } from "../crypto/client";
import { report } from "../report";
import { atkinson, fileKind } from "./media";
import type { FileRec } from "./types";
import { FileLoadError } from "./loadError";

export { fileKind, fileSize, type FileKind } from "./media";

/** Without object storage a file is one encrypted record, so there is a ceiling. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** With it, every file is encrypted in the browser and kept in the bucket, whatever its size. */
export const MAX_EXTERNAL_BYTES = 100 * 1024 * 1024;
/** A photo already within PHOTO_EDGE and this light is kept untouched. */
const KEEP_BYTES = 2 * 1024 * 1024;
/** The longest side a photo keeps. Anything bigger is resized here, before it is encrypted. */
export const PHOTO_EDGE = 2048;

/**
 * A photo ready to keep: still images bigger than PHOTO_EDGE are redrawn smaller as JPEG.
 * GIFs (which may move) and anything that won't decode are kept as they are.
 */
export async function shrinkPhoto(f: File): Promise<File> {
  if (fileKind(f.type, f.name) !== "image" || f.type === "image/gif" || typeof createImageBitmap !== "function") return f;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(f);
  } catch {
    return f;
  }
  const scale = Math.min(1, PHOTO_EDGE / Math.max(bmp.width, bmp.height));
  if (scale === 1 && f.size <= KEEP_BYTES) {
    bmp.close();
    return f;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return f;
  ctx.fillStyle = "#fff"; // transparent PNGs become white paper, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob || blob.size >= f.size) return f;
  return new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

/** The browser's File as a record, base64 without the data-URL prefix. */
export function readFile(f: File): Promise<Omit<FileRec, "created"> | null> {
  if (f.size === 0 || f.size > MAX_FILE_BYTES) return Promise.resolve(null);
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result);
      resolve({ type: "file", name: f.name || "file", mime: f.type || "application/octet-stream", size: f.size, data: s.slice(s.indexOf(",") + 1) });
    };
    r.onerror = () => resolve(null);
    r.readAsDataURL(f);
  });
}

const urls = new Map<string, Promise<string>>();
const dithered = new Map<string, Promise<string>>();

/** Download and decrypt a file kept in object storage. */
async function fetchBlob(id: string, expectedSize = 0): Promise<Uint8Array> {
  let url: string;
  try {
    ({ url } = await api.blobUrl(id));
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) throw new FileLoadError("missing", "file missing from storage");
    throw new FileLoadError("offline", "could not ask the server for the file");
  }
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new FileLoadError("offline", "download could not reach storage");
  }
  if (res.status === 404 || res.status === 410) {
    void report("download", new Error("download missing"), { status: String(res.status) });
    throw new FileLoadError("missing", "file missing from storage");
  }
  if (!res.ok) {
    void report("download", new Error("download failed"), { status: String(res.status) });
    throw new FileLoadError("download", "download failed with " + res.status);
  }
  let raw: Uint8Array;
  try {
    raw = new Uint8Array(await res.arrayBuffer());
  } catch {
    throw new FileLoadError("offline", "download was interrupted");
  }
  if (!raw.length && expectedSize > 0) {
    void report("download", new Error("download empty"));
    throw new FileLoadError("missing", "stored copy is empty");
  }
  let plain: Uint8Array | null;
  try {
    plain = await vault.openBlob(id, Comlink.transfer(raw, []));
  } catch {
    plain = null;
  }
  if (!plain) {
    void report("download", new Error("file did not decrypt"));
    throw new FileLoadError("decrypt", "this file didn't decrypt");
  }
  return plain;
}

/** The file's bytes, from the record or from object storage. */
export async function fileBytes(id: string, rec: FileRec): Promise<Uint8Array> {
  if(rec.fromDrive)return driveBytes(rec.fromDrive,id);
  return rec.ext ? fetchBlob(id, rec.size ?? 0) : Uint8Array.from(atob(rec.data), (c) => c.charCodeAt(0));
}

/**
 * A blob: address for the bytes, made once per file. The caller never has to revoke it.
 * Without the record, only a file this device is still uploading can be shown.
 */
export function fileUrl(id: string, rec?: FileRec): Promise<string> {
  let have = urls.get(id);
  if (!have) {
    if (!rec) return Promise.reject(new Error("not here yet"));
    have = fileBytes(id, rec).then((bytes) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: rec.mime })));
    have.catch(() => urls.delete(id)); // a failed download can be tried again
    urls.set(id, have);
  }
  return have;
}

/** A local photo shown while its upload is still running. */
export function holdUrl(id: string, f: File) {
  urls.set(id, Promise.resolve(URL.createObjectURL(f)));
}

/**
 * The black-and-white print of a photo: shrunk to `edge` pixels and dithered (Atkinson) to two
 * inks, like the rest of the suite. Only the copy on screen changes; the stored original keeps its colour.
 */
export function ditheredUrl(id: string, rec?: FileRec, edge = 640): Promise<string> {
  let have = dithered.get(id);
  if (!have) {
    if (!rec && !urls.has(id)) return Promise.reject(new Error("not here yet"));
    have = fileUrl(id, rec).then((src) => ditherImage(src, edge));
    have.catch(() => dithered.delete(id));
    dithered.set(id, have);
  }
  return have;
}

async function ditherImage(src: string, edge: number): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  atkinson(image.data, w, h);
  ctx.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? URL.createObjectURL(blob) : src;
}

let info: Promise<{ enabled: boolean; max_bytes: number }> | null = null;
/**
 * Whether this server keeps files in object storage. Asked once. A failed question is asked again
 * next time and never read as "no", which would put a file in the database.
 */
export const storageInfo = () =>
  (info ??= api.blobsInfo().catch((e) => {
    info = null;
    throw e;
  }));

/** The most one file may be, given where this server keeps files. */
export async function maxFileBytes(): Promise<number> {
  return (await storageInfo()).enabled ? MAX_EXTERNAL_BYTES : MAX_FILE_BYTES;
}

/**
 * Encrypt a file here, reserve room, and put it in the bucket. The file's bytes never leave
 * the browser unencrypted. `step` hears 1 once it is encrypted and 2 once the bytes are sent.
 * Throws an ApiError (storage_full, network…) for the caller to show.
 */
export async function uploadFile(id: string, f: File, step: (n: 1 | 2) => void = () => {}): Promise<void> {
  const sealed = await vault.sealBlob(id, new Uint8Array(await f.arrayBuffer()));
  const { url } = await api.reserveBlob(id, sealed.length);
  step(1);
  let res: Response;
  try {
    res = await fetch(url, { method: "PUT", body: sealed as BlobPart });
  } catch {
    throw new ApiError("network", 0);
  }
  if (!res.ok) throw new ApiError("upload_incomplete", res.status);
  step(2);
  await api.commitBlob(id);
}
