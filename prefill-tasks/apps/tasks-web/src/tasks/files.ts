import {driveBytes,driveRecord} from "../DrivePicker";
import * as Comlink from "comlink";
import { api, ApiError } from "../api";
import { vault } from "../crypto/client";
import { report } from "../report";

/** The most one attached file may be. The server's own limit can be lower. */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

/** Where a task's files go. The real one encrypts here and keeps them in object storage. */
export type FileStore = {
  /** Whether files can be kept at all, and how big one may be. */
  limit(): Promise<number>;
  upload(id: string, file: File): Promise<void>;
  /** The decrypted bytes, not kept: for saving many files one after another. */
  bytes(id: string): Promise<Uint8Array>;
  /** A blob: address for the decrypted file. */
  url(id: string, mime: string): Promise<string>;
  remove(id: string): Promise<void>;
};

/** "1.2 MB", "340 KB". */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** Types that open in the browser itself. SVG and HTML never do, since they can run code. */
const VIEWABLE = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "text/plain", "video/mp4", "audio/mpeg"]);
export const viewable = (mime: string) => VIEWABLE.has(mime.toLowerCase());

async function decrypted(id: string): Promise<Uint8Array> {
  const meta=await driveRecord("tasks",id).catch(e=>{if(e.message==="Missing record")return null;throw e})
  if(meta?.fromDrive)return driveBytes(meta.fromDrive,id)
  const { url } = await api.blobUrl(id);
  const res = await fetch(url);
  if (!res.ok) {
    void report("download", new Error("download failed"), { status: String(res.status) });
    throw new Error("download failed");
  }
  const plain = await vault.openBlob(id, Comlink.transfer(new Uint8Array(await res.arrayBuffer()), []));
  if (!plain) {
    void report("download", new Error("file did not decrypt"));
    throw new Error("this file didn't decrypt");
  }
  return plain;
}

function encryptedFiles(): FileStore {
  const urls = new Map<string, string>();
  let info: Promise<{ enabled: boolean; max_bytes: number }> | null = null;
  const storage = () => (info ??= api.blobsInfo().catch(() => ({ enabled: false, max_bytes: 0 })));
  return {
    async limit() {
      const i = await storage();
      return i.enabled ? Math.min(MAX_FILE_BYTES, i.max_bytes || MAX_FILE_BYTES) : 0;
    },
    async upload(id, f) {
      const sealed = await vault.sealBlob(id, new Uint8Array(await f.arrayBuffer()));
      // Room is reserved first, so a full account is told before the upload starts.
      const { url } = await api.reserveBlob(id, sealed.length);
      let res: Response;
      try {
        res = await fetch(url, { method: "PUT", body: sealed as BlobPart });
      } catch {
        throw new ApiError("network", 0);
      }
      if (!res.ok) throw new ApiError("upload_incomplete", res.status);
      await api.commitBlob(id);
      const metadata = {type:"file",name:f.name,mime:f.type,size:f.size,created:Date.now(),ext:true,data:""};
      await api.putRecord(id,0,await vault.sealRecord(id,metadata),"file");
    },
    bytes: decrypted,
    async url(id, mime) {
      const have = urls.get(id);
      if (have) return have;
      const plain = await decrypted(id);
      const out = URL.createObjectURL(new Blob([plain as BlobPart], { type: viewable(mime) ? mime : "application/octet-stream" }));
      urls.set(id, out);
      return out;
    },
    async remove(id) {
      const u = urls.get(id);
      if (u) URL.revokeObjectURL(u);
      urls.delete(id);
      await api.deleteBlob(id).catch((e) => {
        // Already gone is fine; anything else is retried the next time the task is deleted or cleaned.
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      });
    },
  };
}

export const fileStore = encryptedFiles();


// Old task records held the only copy of each filename. Before unlinking,
// preserve that encrypted metadata so the blob can still be found in Drive.
export async function preserveAttachment(file:import("./types").Attachment) {
 try {await driveRecord("tasks",file.id);return}
 catch(e){if(!(e instanceof Error)||e.message!=="Missing record")return}
 try {await api.blobUrl(file.id)}
 catch(e){if(e instanceof ApiError&&e.status===404)return;throw e}
 const meta={type:"file",name:file.name,mime:file.mime,size:file.size,created:file.added,data:"",ext:true}
 try{await api.putRecord(file.id,0,await vault.sealRecord(file.id,meta),"file")}
 catch(e){if(!(e instanceof ApiError&&e.code==="version_conflict"))throw e}
}
