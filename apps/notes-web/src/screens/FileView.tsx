import { lazy, Suspense, useEffect, useState } from "react";
import { fileKind, fileUrl } from "../notes/files";
import { formatBytes } from "../format";
import { Icon } from "../icons";
import type { FileRec } from "../notes/types";

function useFile(id: string, rec: FileRec | undefined): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    let live = true;
    setState({ url: null, failed: false });
    if (rec)
      void fileUrl(id, rec).then(
        (url) => live && setState({ url, failed: false }),
        () => live && setState({ url: null, failed: true }),
      );
    return () => {
      live = false;
    };
  }, [id, rec]);
  return state;
}

/** A blob: address for a stored file, once it is ready. */
export const useFileUrl = (id: string, rec: FileRec | undefined): string | null => useFile(id, rec).url;

const PdfPreview = lazy(() => import("./PdfPreview"));

/** What kinds can be shown in place. Everything else is only ever a link. */
export const canEmbed = (rec: FileRec) => fileKind(rec.mime, rec.name) !== "other";

/**
 * A file, either embedded (pictures, video, sound and PDFs shown in place, like `![x](y)`)
 * or as a link (one line with the name, like `[x](y)`). Files that can't be shown are always links.
 */
export function FileView({ id, rec, embed = true, onOpenPdf, className = "" }: { id: string; rec: FileRec; embed?: boolean; onOpenPdf?: (id: string) => void; className?: string }) {
  const kind = fileKind(rec.mime, rec.name);
  const show = embed && kind !== "other";
  const { url, failed } = useFile(id, show && kind !== "pdf" ? rec : undefined);
  const download = async () => {
    const u = await fileUrl(id, rec);
    const a = document.createElement("a");
    a.href = u;
    a.download = rec.name;
    a.click();
  };
  // Gone from the server, or unreadable: say so rather than loading for ever.
  if (failed) return <p className="m-0 grid h-24 place-items-center font-mono text-[12px] text-muted">Couldn't open {rec.name}. It may have been deleted.</p>;
  if (show && kind === "image") return url ? <img src={url} alt={rec.name} className={`max-h-[560px] max-w-full ${className}`} /> : <Loading name={rec.name} />;
  if (show && kind === "video") return url ? <video src={url} controls preload="metadata" className={`max-h-[560px] w-full bg-black ${className}`} /> : <Loading name={rec.name} />;
  if (show && kind === "audio") return url ? <audio src={url} controls preload="metadata" className={`w-full ${className}`} /> : <Loading name={rec.name} />;
  if (show && kind === "pdf")
    return (
      <div className={`h-[560px] ${className}`}>
        <Suspense fallback={<Loading name={rec.name} />}>
          <PdfPreview id={id} rec={rec} onOpen={onOpenPdf} />
        </Suspense>
      </div>
    );
  return <FileChip id={id} rec={rec} onOpenPdf={onOpenPdf} onDownload={download} className={className} />;
}

/** A file as one slim line, the same height and shape as a tab: icon, name, size, and what you can do with it. */
export function FileChip({ id, rec, onOpenPdf, onDownload, trailing, className = "" }: { id: string; rec: FileRec; onOpenPdf?: (id: string) => void; onDownload: () => void; trailing?: React.ReactNode; className?: string }) {
  const kind = fileKind(rec.mime, rec.name);
  const act = "px-1.5 text-muted hover:bg-ink hover:text-paper";
  return (
    <div className={`notch-sm flex h-7 items-center gap-2 bg-hair/50 pr-1 pl-2.5 text-[13px] hover:bg-hair ${className}`}>
      <Icon name={kind === "pdf" ? "file" : "download"} />
      <span className="min-w-0 truncate">{rec.name}</span>
      <span className="shrink-0 font-mono text-[11px] text-muted">{formatBytes(rec.size)}</span>
      <span className="ml-auto flex shrink-0 items-center">
        {kind === "pdf" && onOpenPdf && (
          <button type="button" onClick={() => onOpenPdf(id)} className={act}>
            Read
          </button>
        )}
        <button type="button" onClick={onDownload} className={act} title="Download">
          Save
        </button>
        <a className={act} href={`/drive/#${id}`} target="_blank" rel="noopener">Drive</a>
        {trailing}
      </span>
    </div>
  );
}

const Loading = ({ name }: { name: string }) => <p className="m-0 grid h-24 place-items-center font-mono text-[12px] text-muted">Opening {name}…</p>;

/** A file opened over the canvas. Closes on Escape or a click outside. */
export function FileLightbox({ id, rec, onClose, onOpenPdf }: { id: string; rec: FileRec; onClose: () => void; onOpenPdf?: (id: string) => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div role="dialog" aria-label={rec.name} className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-6" onClick={onClose}>
      <div className="max-h-full w-full max-w-[880px] overflow-auto border border-ink bg-paper p-3" onClick={(e) => e.stopPropagation()}>
        <FileView id={id} rec={rec} onOpenPdf={onOpenPdf} />
        <div className="mt-2 flex justify-end">
          <button type="button" onClick={onClose} className="border border-ink px-3 py-1 text-[13px] font-medium hover:bg-ink hover:text-paper">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
