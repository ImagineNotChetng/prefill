import { Node, ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../icons";
import { parse, toSvg } from "../notes/draw";
import type { Entry, FileRec, Page, Picture } from "../notes/types";

/** What an embedded drawing needs from the app: the drawings, and a way to open one. */
export type DrawingsApi = {
  pages: Map<string, Entry<Page>>;
  images: Map<string, Entry<Picture>>;
  files: Map<string, Entry<FileRec>>;
  /** Store a dropped file; null when it is empty or too big. */
  addFile: (f: File) => Promise<string | null>;
  /** Open a stored PDF in the reader. */
  openPdf: (fileId: string) => void;
  open: (id: string) => void;
};
export const DrawingsCtx = createContext<DrawingsApi | null>(null);

const SYNTAX = /^::drawing\[([0-9a-fA-F-]{8,64})(?: h=(\d{2,4}))?\][ \t]*(?:\n|$)/;
const MIN_H = 120;
const MAX_H = 1200;

/** Immersive preview: wheel or pinch to zoom, drag to pan, double-tap to toggle. */
function DrawingZoom({ title, svg, onClose, onEdit }: { title: string; svg: string; onClose: () => void; onEdit: () => void }) {
  const [k, setK] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; k: number; cx: number; cy: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
      if (e.key === "+" || e.key === "=") setK((v) => Math.min(6, v * 1.25));
      if (e.key === "-") setK((v) => Math.max(1, v / 1.25));
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const zoomTo = (next: number, cx = 0, cy = 0) => {
    const clamped = Math.min(6, Math.max(1, next));
    const ratio = clamped / k;
    setPos((p) => (clamped === 1 ? { x: 0, y: 0 } : { x: (p.x - cx) * ratio + cx, y: (p.y - cy) * ratio + cy }));
    setK(clamped);
  };

  return createPortal(
    <div className="drawing-zoom" role="dialog" aria-modal="true" aria-label={`Preview of ${title}`}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hair bg-paper px-3">
        <Icon name="canvas" />
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{title}</span>
        <button type="button" className="action h-8" onClick={onEdit}>
          Edit drawing
        </button>
        <button type="button" className="action h-8" aria-label="Close preview" onClick={onClose}>
          Close ×
        </button>
      </div>
      <div
        ref={stage}
        className="drawing-zoom-stage"
        onWheel={(e) => {
          e.preventDefault();
          const r = stage.current!.getBoundingClientRect();
          zoomTo(k * (e.deltaY < 0 ? 1.12 : 0.89), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
        }}
        onDoubleClick={(e) => {
          const r = stage.current!.getBoundingClientRect();
          zoomTo(k > 1 ? 1 : 2.2, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
          }
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          const next = { x: e.clientX, y: e.clientY };
          pointers.current.set(e.pointerId, next);
          if (pointers.current.size === 2 && gesture.current) {
            const [a, b] = [...pointers.current.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const g = gesture.current;
            const r = stage.current!.getBoundingClientRect();
            zoomTo(g.k * (dist / Math.max(1, g.dist)), g.cx - r.left - r.width / 2, g.cy - r.top - r.height / 2);
          } else if (pointers.current.size === 1 && k > 1) {
            setPos((p) => ({ x: p.x + next.x - prev.x, y: p.y + next.y - prev.y }));
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size < 2) gesture.current = null;
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          gesture.current = null;
        }}
      >
        <div className="drawing-zoom-inner" style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${k})` }} dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      <div className="drawing-zoom-bar">
        <button type="button" className="action h-9" aria-label="Zoom out" disabled={k <= 1} onClick={() => zoomTo(k / 1.3)}>
          −
        </button>
        <span className="w-14 text-center font-mono text-[12px] text-muted">{Math.round(k * 100)}%</span>
        <button type="button" className="action h-9" aria-label="Zoom in" disabled={k >= 6} onClick={() => zoomTo(k * 1.3)}>
          +
        </button>
        <button
          type="button"
          className="action h-9"
          onClick={() => {
            setK(1);
            setPos({ x: 0, y: 0 });
          }}
        >
          Reset
        </button>
        <span className="ml-2 hidden font-mono text-[11px] text-muted sm:inline">Pinch or scroll to zoom · drag to pan</span>
      </div>
    </div>,
    document.body,
  );
}

function View({ node, selected, deleteNode, updateAttributes }: NodeViewProps) {
  const api = useContext(DrawingsCtx);
  const id = node.attrs.id as string;
  const page = api?.pages.get(id);
  const doc = page && page.data.kind === "canvas" ? page.data.body : null;
  const svg = useMemo(() => (doc === null ? "" : toSvg(parse(doc), 16, (b) => api?.images.get(b)?.data.data)), [doc, api?.images]);
  const height = (node.attrs.h as number | null) ?? 480;
  const empty = doc !== null && parse(doc).els.length === 0;
  const [zoom, setZoom] = useState(false);
  return (
    <NodeViewWrapper className="my-4" data-drawing={id}>
      <figure
        contentEditable={false}
        className={`m-0 border bg-paper ${selected ? "border-ink" : "border-hair"}`}
        style={selected ? { outline: "1px dashed var(--color-ink)", outlineOffset: 3 } : undefined}
      >
        <div className="flex h-8 items-center gap-2 border-b border-hair px-2.5 font-mono text-[12px] text-muted">
          <Icon name="canvas" />
          <span className="min-w-0 flex-1 truncate">{page ? page.data.title || "Untitled drawing" : "Missing drawing"}</span>
          {page && (
            <button type="button" onClick={() => api?.open(id)} className="px-1.5 hover:bg-ink hover:text-paper" title="Open the drawing to edit">
              Open
            </button>
          )}
          <button type="button" aria-label="Remove from page" title="Remove from this page (the drawing is kept)" onClick={deleteNode} className="grid size-6 place-items-center hover:bg-ink hover:text-paper">
            <Icon name="x" />
          </button>
        </div>
        {page && doc !== null ? (
          <button
            type="button"
            onClick={() => setZoom(true)}
            aria-label={`Preview ${page.data.title || "drawing"} full screen`}
            title="Tap to preview · pinch or scroll to zoom"
            className="drawing-embed block w-full cursor-zoom-in overflow-hidden p-3 text-left"
            style={{ maxHeight: height }}
          >
            {empty ? <span className="grid h-24 place-items-center font-mono text-[12px] text-muted">Empty drawing</span> : <span dangerouslySetInnerHTML={{ __html: svg }} />}
          </button>
        ) : (
          <p className="m-0 grid h-20 place-items-center font-mono text-[12px] text-muted">This drawing was deleted or isn't here yet.</p>
        )}
        {page && doc !== null && !empty && (
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize the drawing preview"
            aria-valuenow={height}
            aria-valuemin={MIN_H}
            aria-valuemax={MAX_H}
            tabIndex={0}
            title="Drag to resize"
            className="h-2 cursor-ns-resize border-t border-hair hover:bg-ink focus-visible:bg-ink"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.focus();
              const y0 = e.clientY, h0 = height;
              const move = (m: PointerEvent) => updateAttributes({ h: Math.min(MAX_H, Math.max(MIN_H, Math.round(h0 + m.clientY - y0))) });
              const up = () => {
                removeEventListener("pointermove", move);
                removeEventListener("pointerup", up);
              };
              addEventListener("pointermove", move);
              addEventListener("pointerup", up);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                updateAttributes({ h: Math.min(MAX_H, Math.max(MIN_H, height + (e.key === "ArrowDown" ? 40 : -40))) });
              }
            }}
          />
        )}
      </figure>
      {zoom && page && svg && (
        <DrawingZoom
          title={page.data.title || "Untitled drawing"}
          svg={svg}
          onClose={() => setZoom(false)}
          onEdit={() => {
            setZoom(false);
            api?.open(id);
          }}
        />
      )}
    </NodeViewWrapper>
  );
}

/** A drawing page shown inside a text page. Saved as one line: ::drawing[page-id] */
export const DrawingEmbed = Node.create({
  name: "drawing",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({ id: { default: "" }, h: { default: null } }),
  parseHTML: () => [{ tag: "div[data-drawing]", getAttrs: (el) => ({ id: (el as HTMLElement).dataset.drawing ?? "", h: Number((el as HTMLElement).dataset.h) || null }) }],
  renderHTML: ({ node }) => ["div", { "data-drawing": node.attrs.id, "data-h": node.attrs.h ?? "" }],
  // the resize handle must get its own mouse events, not start a drag of the whole block
  addNodeView: () => ReactNodeViewRenderer(View, { stopEvent: ({ event }) => (event.target as HTMLElement | null)?.closest?.("[role=separator]") != null }),
  markdownTokenName: "drawing",
  markdownTokenizer: {
    name: "drawing",
    level: "block",
    start: (src: string) => src.indexOf("::drawing["),
    tokenize: (src: string) => {
      const m = SYNTAX.exec(src);
      return m ? ({ type: "drawing", raw: m[0], id: m[1], h: m[2] ? Math.min(MAX_H, Math.max(MIN_H, Number(m[2]))) : null } as never) : undefined;
    },
  },
  parseMarkdown: (token) => ({ type: "drawing", attrs: { id: String((token as { id?: string }).id ?? ""), h: (token as { h?: number }).h ?? null } }),
  renderMarkdown: (node: { attrs?: { id?: string; h?: number | null } }) => `::drawing[${node.attrs?.id ?? ""}${node.attrs?.h ? ` h=${node.attrs.h}` : ""}]\n`,
});
