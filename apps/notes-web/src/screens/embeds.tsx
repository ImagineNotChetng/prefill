import { Extension, Node, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes, type NodeViewProps } from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { useContext } from "react";
import { Icon } from "../icons";
import { fileKind, fileUrl } from "../notes/files";
import { DrawingsCtx } from "./drawing";
import { PixelIcon, PIXEL_ICONS } from "./PageBits";
import { canEmbed, FileChip, FileView } from "./FileView";
import { renderList, type Cmd } from "./slash";
import type { Entry, Page } from "../notes/types";

const ID = "[0-9a-fA-F-]{8,64}";

// ── a file in the text: ::file[id]

function FileBlock({ node, selected, deleteNode, updateAttributes }: NodeViewProps) {
  const api = useContext(DrawingsCtx);
  const id = node.attrs.id as string;
  const rec = api?.files.get(id)?.data;
  const link = node.attrs.link === true;
  const remove = (
    <button type="button" aria-label="Remove from page" title="Remove from this page (the file is kept for a day)" onClick={deleteNode} className="grid size-5 place-items-center text-muted hover:bg-ink hover:text-paper">
      <Icon name="x" />
    </button>
  );
  const embed = rec && canEmbed(rec) && (
    <button type="button" aria-pressed={!link} title={link ? "Show it here" : "Show only a link"} onClick={() => updateAttributes({ link: !link })} className="px-1.5 hover:bg-ink hover:text-paper">
      {link ? "Embed" : "Link"}
    </button>
  );
  // As a link it is one slim line, like a tab; embedded it gets a frame with a small header.
  if (rec && (link || !canEmbed(rec))) {
    return (
      <NodeViewWrapper className="my-1.5" data-file={id}>
        <div contentEditable={false} style={selected ? { outline: "1px dashed var(--color-ink)", outlineOffset: 2 } : undefined}>
          <FileChip
            id={id}
            rec={rec}
            onOpenPdf={api?.openPdf}
            onDownload={async () => {
              const a = document.createElement("a");
              a.href = await fileUrl(id, rec);
              a.download = rec.name;
              a.click();
            }}
            trailing={
              <>
                {embed && <span className="text-[13px] text-muted [&>button]:text-muted">{embed}</span>}
                {remove}
              </>
            }
          />
        </div>
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper className="my-4" data-file={id}>
      <figure contentEditable={false} className={`m-0 border bg-paper ${selected ? "border-ink" : "border-hair"}`} style={selected ? { outline: "1px dashed var(--color-ink)", outlineOffset: 3 } : undefined}>
        <div className="flex h-8 items-center gap-2 border-b border-hair px-2.5 font-mono text-[12px] text-muted">
          <Icon name="file" />
          <span className="min-w-0 flex-1 truncate">{rec ? rec.name : "Missing file"}</span>
          {embed}
          {remove}
        </div>
        {rec ? <FileView id={id} rec={rec} embed={!link} onOpenPdf={api?.openPdf} /> : <p className="m-0 grid h-20 place-items-center font-mono text-[12px] text-muted">This file was deleted or isn't here yet.</p>}
      </figure>
    </NodeViewWrapper>
  );
}

export const FileEmbed = Node.create({
  name: "fileEmbed",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({ id: { default: "" }, link: { default: false } }),
  parseHTML: () => [{ tag: "div[data-file]", getAttrs: (el) => ({ id: (el as HTMLElement).dataset.file ?? "", link: (el as HTMLElement).dataset.link === "1" }) }],
  renderHTML: ({ node }) => ["div", { "data-file": node.attrs.id, "data-link": node.attrs.link ? "1" : "0" }],
  addNodeView: () => ReactNodeViewRenderer(FileBlock),
  markdownTokenName: "fileEmbed",
  markdownTokenizer: {
    name: "fileEmbed",
    level: "block",
    start: (src: string) => src.indexOf("::file["),
    tokenize: (src: string) => {
      const m = new RegExp(`^::file\\[(${ID})( link)?\\][ \\t]*(?:\\n|$)`).exec(src);
      return m ? ({ type: "fileEmbed", raw: m[0], id: m[1], link: !!m[2] } as never) : undefined;
    },
  },
  parseMarkdown: (token) => ({ type: "fileEmbed", attrs: { id: String((token as { id?: string }).id ?? ""), link: (token as { link?: boolean }).link === true } }),
  renderMarkdown: (node: { attrs?: { id?: string; link?: boolean } }) => `::file[${node.attrs?.id ?? ""}${node.attrs?.link ? " link" : ""}]\n`,
});

/** Files dropped or pasted into the text become file blocks at that spot. */
export const DropFiles = Extension.create<{ add: (f: File) => Promise<string | null>; tooBig: (n: number) => void }>({
  name: "dropFiles",
  addOptions: () => ({ add: async () => null, tooBig: () => {} }),
  addProseMirrorPlugins() {
    const opts = this.options;
    const editor = this.editor;
    const take = (files: File[], at?: number) => {
      void (async () => {
        const nodes: { type: string; attrs: { id: string } }[] = [];
        let bad = 0;
        for (const f of files) {
          const id = await opts.add(f);
          if (id) nodes.push({ type: "fileEmbed", attrs: { id } });
          else bad++;
        }
        if (bad) opts.tooBig(bad);
        if (nodes.length) editor.chain().focus().insertContentAt(at ?? editor.state.selection.to, nodes).run();
      })();
    };
    return [
      new Plugin({
        key: new PluginKey("dropFiles"),
        props: {
          handleDrop(view, event) {
            const files = Array.from(event.dataTransfer?.files ?? []);
            if (!files.length) return false;
            event.preventDefault();
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
            take(files, at);
            return true;
          },
          handlePaste(_view, event) {
            const files = Array.from(event.clipboardData?.files ?? []);
            if (!files.length) return false;
            event.preventDefault();
            take(files);
            return true;
          },
        },
      }),
    ];
  },
});

// ── a link to another page: [[id|Title]]

function LinkView({ node, selected }: NodeViewProps) {
  const api = useContext(DrawingsCtx);
  const id = node.attrs.id as string;
  const page = api?.pages.get(id);
  const title = page ? page.data.title || "Untitled" : (node.attrs.label as string) || "Missing page";
  return (
    <NodeViewWrapper as="span" className="inline">
      <a
        href="#"
        contentEditable={false}
        data-wikilink={id}
        onClick={(e) => {
          e.preventDefault();
          if (page) api?.open(id);
        }}
        title={page ? `Open ${title}` : "This page was deleted"}
        className={`page-link ${page ? "" : "line-through opacity-60"} ${selected ? "bg-ink text-paper" : ""}`}
      >
        {title}
      </a>
    </NodeViewWrapper>
  );
}

export const PageLink = Node.create({
  name: "pageLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ id: { default: "" }, label: { default: "" } }),
  parseHTML: () => [{ tag: "a[data-wikilink]", getAttrs: (el) => ({ id: (el as HTMLElement).dataset.wikilink ?? "", label: el.textContent ?? "" }) }],
  renderHTML: ({ node, HTMLAttributes }) => ["a", mergeAttributes(HTMLAttributes, { "data-wikilink": node.attrs.id }), node.attrs.label],
  addNodeView: () => ReactNodeViewRenderer(LinkView),
  markdownTokenName: "pageLink",
  markdownTokenizer: {
    name: "pageLink",
    level: "inline",
    start: (src: string) => src.indexOf("[["),
    tokenize: (src: string) => {
      const m = new RegExp(`^\\[\\[(${ID})\\|([^\\]\\n]*)\\]\\]`).exec(src);
      return m ? ({ type: "pageLink", raw: m[0], id: m[1], label: m[2] } as never) : undefined;
    },
  },
  parseMarkdown: (token) => ({ type: "pageLink", attrs: { id: String((token as { id?: string }).id ?? ""), label: String((token as { label?: string }).label ?? "") } }),
  renderMarkdown: (node: { attrs?: { id?: string; label?: string } }) => `[[${node.attrs?.id ?? ""}|${(node.attrs?.label ?? "").replace(/[\]\n]/g, " ")}]]`,
});

/** `[[` offers the other pages, and a way to make a new one. */
export const PageLinkPicker = Extension.create<{ pages: () => Entry<Page>[]; self: () => string; create: (title: string) => string }>({
  name: "pageLinkPicker",
  addOptions: () => ({ pages: () => [], self: () => "", create: () => "" }),
  addProseMirrorPlugins() {
    const o = this.options;
    return [
      Suggestion<Cmd, Cmd>({
        pluginKey: new PluginKey("pageLinkPicker"),
        editor: this.editor,
        char: "[[",
        allowSpaces: true,
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }) => {
          const q = query.trim().toLowerCase();
          const put = (id: string, label: string) => (e: import("@tiptap/react").Editor, r: import("@tiptap/react").Range) =>
            e.chain().focus().deleteRange(r).insertContent([{ type: "pageLink", attrs: { id, label } }, { type: "text", text: " " }]).run();
          const found = o
            .pages()
            .filter((p) => p.id !== o.self() && (!q || (p.data.title || "Untitled").toLowerCase().includes(q)))
            .sort((a, b) => Number((b.data.title || "").toLowerCase().startsWith(q)) - Number((a.data.title || "").toLowerCase().startsWith(q)) || b.data.updated - a.data.updated)
            .slice(0, 8)
            .map((p): Cmd => ({ icon: p.data.kind === "canvas" ? "canvas" : "file", title: p.data.title || "Untitled", keywords: "", run: put(p.id, p.data.title || "Untitled") }));
          const title = query.trim();
          if (title && !found.some((c) => c.title.toLowerCase() === title.toLowerCase())) found.push({ icon: "plus", title: `New page: ${title}`, keywords: "", run: (e, r) => put(o.create(title), title)(e, r) });
          return found;
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: renderList,
      }),
    ];
  },
});

// ── a pixel-art sticker: ::sticker[star]

function StickerView({ node }: NodeViewProps) {
  const name = String(node.attrs.name ?? "star");
  return (
    <NodeViewWrapper as="span" className="inline">
      <span contentEditable={false} data-sticker={name} className="note-sticker" title={`Sticker: ${name}`}>
        <PixelIcon name={name} size={20} />
      </span>
    </NodeViewWrapper>
  );
}

export const Sticker = Node.create({
  name: "sticker",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ name: { default: "star" } }),
  parseHTML: () => [{ tag: "span[data-sticker]", getAttrs: (el) => ({ name: (el as HTMLElement).dataset.sticker ?? "star" }) }],
  renderHTML: ({ node }) => ["span", { "data-sticker": node.attrs.name, class: "note-sticker" }, `:${node.attrs.name}:`],
  addNodeView: () => ReactNodeViewRenderer(StickerView),
  markdownTokenName: "sticker",
  markdownTokenizer: {
    name: "sticker",
    level: "inline",
    start: (src: string) => src.indexOf("::sticker["),
    tokenize: (src: string) => {
      const m = /^::sticker\[([a-z-]+)\]/.exec(src);
      return m && PIXEL_ICONS[m[1]] ? ({ type: "sticker", raw: m[0], name: m[1] } as never) : undefined;
    },
  },
  parseMarkdown: (token) => ({ type: "sticker", attrs: { name: String((token as { name?: string }).name ?? "star") } }),
  renderMarkdown: (node: { attrs?: { name?: string } }) => `::sticker[${node.attrs?.name ?? "star"}]`,
});

export { fileKind };
