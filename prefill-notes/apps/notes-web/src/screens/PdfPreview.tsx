import { useEffect, useRef, useState } from "react";
import { fileBytes } from "../notes/files";
import { pdfjs } from "../notes/pdfjs";
import type { FileRec } from "../notes/types";

/** A PDF shown in place: one page at a time, with arrows. Opening it in the reader is one click. */
export default function PdfPreview({ id, rec, onOpen, height }: { id: string; rec: FileRec; onOpen?: (id: string) => void; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    let task: pdfjs.PDFDocumentLoadingTask | null = null;
    setError(false);
    void (async () => {
      try {
        task = pdfjs.getDocument({ data: await fileBytes(id, rec) });
        const d = await task.promise;
        if (live) setPdf(d);
      } catch {
        if (live) setError(true);
      }
    })();
    return () => {
      live = false;
      void task?.destroy();
    };
  }, [id, rec]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || !canvas.current || !width) return;
    let live = true;
    let render: pdfjs.RenderTask | null = null;
    void pdf.getPage(page).then((p) => {
      if (!live || !canvas.current) return;
      const base = p.getViewport({ scale: 1 });
      const scale = Math.min(width / base.width, height ? height / base.height : Infinity);
      const view = p.getViewport({ scale });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cv = canvas.current;
      cv.width = Math.floor(view.width * dpr);
      cv.height = Math.floor(view.height * dpr);
      cv.style.width = `${view.width}px`;
      cv.style.height = `${view.height}px`;
      render = p.render({ canvas: cv, canvasContext: cv.getContext("2d")!, viewport: view, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] });
      render.promise.catch(() => {});
    });
    return () => {
      live = false;
      render?.cancel();
    };
  }, [pdf, page, width, height]);

  if (error) return <p className="m-0 grid h-24 place-items-center font-mono text-[12px] text-muted">This PDF couldn't be opened.</p>;
  return (
    <div className="flex h-full min-h-0 flex-col bg-side">
      <div ref={box} className="grid min-h-0 flex-1 place-items-center overflow-hidden">
        {pdf ? <canvas ref={canvas} className="bg-white" aria-label={`Page ${page} of ${pdf.numPages}`} /> : <span className="py-8 font-mono text-[12px] text-muted">Opening…</span>}
      </div>
      {pdf && (
        <div className="flex shrink-0 items-center gap-2 border-t border-hair bg-paper px-2 py-1 font-mono text-[12px]" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-1.5 hover:bg-ink hover:text-paper disabled:opacity-30">
            ‹
          </button>
          <span>
            {page} / {pdf.numPages}
          </span>
          <button type="button" aria-label="Next page" disabled={page >= pdf.numPages} onClick={() => setPage((p) => p + 1)} className="px-1.5 hover:bg-ink hover:text-paper disabled:opacity-30">
            ›
          </button>
          {onOpen && (
            <button type="button" onClick={() => onOpen(id)} className="ml-auto border border-ink px-2 py-0.5 font-sans text-[12px] font-medium hover:bg-ink hover:text-paper">
              Read
            </button>
          )}
        </div>
      )}
    </div>
  );
}
