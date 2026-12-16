import { createContext, useContext, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type JSONContent, type ReactNodeViewProps } from "@tiptap/react";
import { Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Icon, type IconName } from "../icons";
import { AppGlyph } from "../AppMenu";
import { formatBytes } from "../format";
import { fileKind } from "../notes/files";
import { base64ToBytes, attachmentIds, type SharedAttachment } from "./share";
import { bytes, download, isFile, type Data, type Item } from "./storage";
import { docxBlob } from "./docx";

type AttachmentRender = (id: string, opts: { editable: boolean; selected: boolean; deleteNode: () => void }) => ReactNode;
const AttachmentContext = createContext<AttachmentRender | null>(null);

function AttachmentView({ node, selected, deleteNode, editor }: ReactNodeViewProps) {
  const render = useContext(AttachmentContext);
  const id = String(node.attrs.id ?? "");
  return (
    <NodeViewWrapper className={`doc-attach-node${selected ? " is-selected" : ""}`} data-attachment-id={id}>
      {render ? (
        render(id, { editable: editor.isEditable, selected, deleteNode })
      ) : (
        <div className="doc-attach doc-attach--missing">Attachment unavailable</div>
      )}
    </NodeViewWrapper>
  );
}

/** A file kept inline in the document body, at the cursor, like a Google Docs smart chip or image. */
export const AttachmentBlock = Node.create({
  name: "attachment",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({ id: { default: "" } }),
  parseHTML: () => [
    {
      tag: "div[data-attachment-id]",
      getAttrs: (el) => ({ id: (el as HTMLElement).dataset.attachmentId ?? "" }),
    },
  ],
  renderHTML: ({ node }) => ["div", { "data-attachment-id": node.attrs.id }],
  addNodeView: () => ReactNodeViewRenderer(AttachmentView),
  markdownTokenName: "attachment",
  markdownTokenizer: {
    name: "attachment",
    level: "block",
    start: (src: string) => src.indexOf("::attachment["),
    tokenize: (src: string) => {
      const m = /^::attachment\[([0-9a-fA-F-]{36})\][ \t]*(?:\n|$)/.exec(src);
      return m ? ({ type: "attachment", raw: m[0], id: m[1] } as never) : undefined;
    },
  },
  parseMarkdown: (token) => ({ type: "attachment", attrs: { id: String((token as { id?: string }).id ?? "") } }),
  renderMarkdown: (node: { attrs?: { id?: string } }) => `::attachment[${node.attrs?.id ?? ""}]\n`,
});

const extensions = [
  StarterKit.configure({ link: { openOnClick: false } }),
  TableKit,
  Markdown,
  AttachmentBlock,
  Placeholder.configure({ placeholder: "Start writing…" }),
];

export function markdown(data: Data) {
  return data.document ? new MarkdownManager({ extensions }).serialize(data.document) : (data.body ?? "");
}

function Tool({
  icon,
  label,
  onClick,
  active,
  disabled,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

function EditorAttachment({
  id,
  editable,
  deleteNode,
  items,
  onOpen,
}: {
  id: string;
  editable: boolean;
  deleteNode: () => void;
  items: Item[];
  onOpen?: (id: string) => void;
}) {
  const item = items.find((i) => i.id === id);
  const missing = !item || item.data.driveTrash;
  const name = item?.data.name || "Attachment";
  const mime = item?.data.mime || "";
  const isImage = !!item && isFile(item) && fileKind(mime, name) === "image";
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let href = "";
    setUrl("");
    setFailed(false);
    if (!item || item.data.driveTrash || !isImage) return;
    void bytes(item).then(
      (raw) => {
        if (!active) return;
        href = URL.createObjectURL(new Blob([raw as BlobPart], { type: mime || "image/*" }));
        setUrl(href);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
      if (href) URL.revokeObjectURL(href);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, item?.version, isImage, mime]);

  const removeButton = editable ? (
    <button
      type="button"
      className="doc-attach__btn"
      aria-label={`Remove ${name}`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        deleteNode();
      }}
    >
      Remove
    </button>
  ) : null;

  if (missing) {
    return (
      <div className="doc-attach doc-attach--missing">
        <span>This attachment is unavailable or in the Trash.</span>
        {removeButton}
      </div>
    );
  }

  if (isImage) {
    return (
      <figure className="doc-attach doc-attach--image">
        {url ? (
          <img src={url} alt={name} />
        ) : (
          <div className="doc-attach__loading">{failed ? "Preview unavailable" : "Decrypting image…"}</div>
        )}
        <figcaption>
          <span className="doc-attach__name">{name}</span>
          <span className="doc-attach__actions">
            {onOpen && (
              <button
                type="button"
                className="doc-attach__btn"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpen(id);
                }}
              >
                Open
              </button>
            )}
            {removeButton}
          </span>
        </figcaption>
      </figure>
    );
  }

  return (
    <div className="doc-attach doc-attach--file">
      <span className="doc-attach__icon" aria-hidden>
        <AppGlyph id="drive" />
      </span>
      <span className="doc-attach__meta">
        <b>{name}</b>
        <small>
          {mime || "File"}
          {item.data.size ? ` · ${formatBytes(item.data.size)}` : ""}
        </small>
      </span>
      {onOpen && (
        <button
          type="button"
          className="doc-attach__btn"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpen(id);
          }}
        >
          Open
        </button>
      )}
      {removeButton}
    </div>
  );
}

function SharedAttachmentView({ attachment, id }: { attachment?: SharedAttachment; id: string }) {
  const [url, setUrl] = useState("");
  const mime = attachment?.mime || "";
  const name = attachment?.name || "Attachment";
  const isImage = !!attachment && fileKind(mime, name) === "image";

  useEffect(() => {
    if (!attachment) return;
    const blob = new Blob([base64ToBytes(attachment.data) as BlobPart], { type: mime || "application/octet-stream" });
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [attachment, mime]);

  if (!attachment) {
    return (
      <div className="doc-attach doc-attach--missing">
        <span>This attachment isn’t in the shared snapshot yet. Ask the owner to update the shared view.</span>
      </div>
    );
  }

  if (isImage) {
    return (
      <figure className="doc-attach doc-attach--image">
        {url ? <img src={url} alt={name} /> : <div className="doc-attach__loading">Opening image…</div>}
        <figcaption>
          <span className="doc-attach__name">{name}</span>
          <span className="doc-attach__actions">
            {url && (
              <a className="doc-attach__btn" href={url} download={name}>
                Download
              </a>
            )}
          </span>
        </figcaption>
      </figure>
    );
  }

  return (
    <div className="doc-attach doc-attach--file">
      <span className="doc-attach__icon" aria-hidden>
        <AppGlyph id="drive" />
      </span>
      <span className="doc-attach__meta">
        <b>{name}</b>
        <small>
          {mime || "File"} · {formatBytes(attachment.size)}
        </small>
      </span>
      {url && (
        <a className="doc-attach__btn" href={url} download={name}>
          Download
        </a>
      )}
      <span className="sr-only">{id}</span>
    </div>
  );
}

export function Docs({
  data,
  change,
  items = [],
  onOpenAttachment,
  insertRef,
}: {
  data: Data;
  change: (data: Data) => void;
  items?: Item[];
  onOpenAttachment?: (id: string) => void;
  insertRef?: MutableRefObject<((id: string) => void) | null>;
}) {
  const [outline, toggle] = useState(() => window.innerWidth > 760);
  const [link, setLink] = useState<string | null>(null);
  const linkSelection = useRef<{ from: number; to: number } | null>(null);
  const [, refresh] = useState(0);
  const latest = useRef(data);
  latest.current = data;
  const changeRef = useRef(change);
  changeRef.current = change;

  const editor = useEditor({
    extensions,
    content: data.document ?? data.body ?? "",
    contentType: data.document ? "json" : "markdown",
    editorProps: { attributes: { class: "page-body prose-placeholder", "aria-label": "Document body" } },
    onUpdate: ({ editor }) => {
      const doc = editor.getJSON();
      const ids = attachmentIds(doc);
      changeRef.current({
        ...latest.current,
        body: undefined,
        document: doc,
        links: ids.length ? ids : undefined,
      });
    },
  });

  // Old docs kept attachments only in `links`. Move those into the document body once, in place.
  useEffect(() => {
    if (!editor) return;
    const existing = new Set(attachmentIds(editor.getJSON()));
    const missing = (latest.current.links ?? []).filter((id) => !existing.has(id));
    if (!missing.length) return;
    const content = missing.flatMap((id) => [
      { type: "attachment", attrs: { id } },
      { type: "paragraph" },
    ]);
    editor.chain().focus("end").insertContent(content).run();
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const update = () => refresh((n) => n + 1);
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || !insertRef) return;
    insertRef.current = (id: string) => {
      editor
        .chain()
        .focus()
        .insertContent([
          { type: "attachment", attrs: { id } },
          { type: "paragraph" },
        ])
        .run();
    };
    return () => {
      insertRef.current = null;
    };
  }, [editor, insertRef]);

  if (!editor) return null;
  const active = {
    h1: editor.isActive("heading", { level: 1 }),
    h2: editor.isActive("heading", { level: 2 }),
    h3: editor.isActive("heading", { level: 3 }),
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    underline: editor.isActive("underline"),
    bullets: editor.isActive("bulletList"),
    numbered: editor.isActive("orderedList"),
    quote: editor.isActive("blockquote"),
    link: editor.isActive("link"),
    table: editor.isActive("table"),
  };
  const canUndo = editor.can().chain().undo().run();
  const canRedo = editor.can().chain().redo().run();
  const headings: { text: string; pos: number; level: number }[] = [];
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name === "heading") headings.push({ text: n.textContent, pos, level: n.attrs.level });
  });
  const chain = () => editor.chain().focus();
  function openLink() {
    linkSelection.current = { from: editor.state.selection.from, to: editor.state.selection.to };
    setLink(editor.getAttributes("link").href ?? "https://");
  }
  function applyLink(remove = false) {
    const range = linkSelection.current;
    const href = (link ?? "").trim();
    if (range) chain().setTextSelection(range).run();
    if (remove || !href) chain().unsetLink().run();
    else if (/^https?:\/\//i.test(href)) chain().setLink({ href }).run();
    setLink(null);
    refresh((n) => n + 1);
  }
  const renderAttachment: AttachmentRender = (id, opts) => (
    <EditorAttachment id={id} editable={opts.editable} deleteNode={opts.deleteNode} items={items} onOpen={onOpenAttachment} />
  );
  return (
    <AttachmentContext.Provider value={renderAttachment}>
      <div className="tools doc-tools" role="group" aria-label="Document tools" onMouseDown={(e) => e.preventDefault()}>
        <Tool icon="sidebar" label="Outline" active={outline} onClick={() => toggle(!outline)} />
        <Tool icon="undo" label="Undo" disabled={!canUndo} onClick={() => chain().undo().run()} />
        <Tool icon="redo" label="Redo" disabled={!canRedo} onClick={() => chain().redo().run()} />
        {([1, 2, 3] as const).map((level) => (
          <Tool
            key={level}
            icon={`h${level}`}
            label={`Heading ${level}`}
            active={active[`h${level}`]}
            onClick={() => chain().toggleHeading({ level }).run()}
          />
        ))}
        <Tool icon="bold" label="Bold" active={active.bold} onClick={() => chain().toggleBold().run()} />
        <Tool icon="italic" label="Italic" active={active.italic} onClick={() => chain().toggleItalic().run()} />
        <Tool icon="underline" label="Underline" active={active.underline} onClick={() => chain().toggleUnderline().run()} />
        <Tool icon="bullets" label="Bulleted list" active={active.bullets} onClick={() => chain().toggleBulletList().run()} />
        <Tool icon="numbered" label="Numbered list" active={active.numbered} onClick={() => chain().toggleOrderedList().run()} />
        <Tool icon="quote" label="Quote" active={active.quote} onClick={() => chain().toggleBlockquote().run()} />
        <Tool icon="link" label="Link" active={active.link} onClick={openLink} />
        <Tool icon="table" label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <Tool icon="addRow" label="Add row below" disabled={!active.table} onClick={() => chain().addRowAfter().run()} />
        <Tool icon="addColumn" label="Add column after" disabled={!active.table} onClick={() => chain().addColumnAfter().run()} />
        <Tool icon="removeTable" label="Remove table" disabled={!active.table} onClick={() => chain().deleteTable().run()} />
        <button
          type="button"
          title="Download Word document (.docx)"
          onClick={() => download(data.name + ".docx", docxBlob(data.name, editor.getJSON()))}
        >
          DOCX ↓
        </button>
        <button type="button" onClick={() => download(data.name + ".md", new Blob([editor.getMarkdown()], { type: "text/markdown" }))}>
          Markdown ↓
        </button>
        <button type="button" onClick={() => window.print()}>
          Print / PDF
        </button>
      </div>
      {link !== null && (
        <div className="doc-link-editor" role="dialog" aria-label="Link address">
          <input
            autoFocus
            aria-label="Link address"
            placeholder="https://…"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setLink(null);
              }
            }}
          />
          <button type="button" className="solid" onClick={() => applyLink()}>
            Apply
          </button>
          <button type="button" onClick={() => applyLink(true)}>
            Remove
          </button>
          <button type="button" onClick={() => setLink(null)}>
            Cancel
          </button>
        </div>
      )}
      <section className="paperdesk">
        {outline && (
          <aside className="docoutline">
            <small>OUTLINE</small>
            {headings.length === 0 && <p className="m-0 text-[12px] text-muted">No headings yet</p>}
            {headings.map((h) => (
              <button
                key={h.pos}
                style={{ paddingLeft: h.level * 10 }}
                onClick={() =>
                  chain()
                    .setTextSelection(h.pos + 1)
                    .scrollIntoView()
                    .run()
                }
              >
                {h.text}
              </button>
            ))}
            <small>{editor.getText().trim().split(/\s+/).filter(Boolean).length} words</small>
          </aside>
        )}
        <article>
          <EditorContent editor={editor} />
        </article>
      </section>
    </AttachmentContext.Provider>
  );
}

/** Read-only renderer for a shared document link. */
export function DocsView({
  data,
}: {
  data: { name: string; document?: JSONContent; body?: string; attachments?: Record<string, SharedAttachment> };
}) {
  const editor = useEditor({
    extensions,
    editable: false,
    content: data.document ?? data.body ?? "",
    contentType: data.document ? "json" : "markdown",
    editorProps: { attributes: { class: "page-body", "aria-label": "Document body" } },
  });
  if (!editor) return null;
  const renderAttachment: AttachmentRender = (id) => (
    <SharedAttachmentView id={id} attachment={data.attachments?.[id]} />
  );
  return (
    <AttachmentContext.Provider value={renderAttachment}>
      <div className="tools doc-tools doc-view-tools" role="group" aria-label="Read-only document actions">
        <span className="view-badge">Read only</span>
        <button
          type="button"
          title="Download Word document (.docx)"
          onClick={() => download(data.name + ".docx", docxBlob(data.name, editor.getJSON()))}
        >
          Download DOCX
        </button>
        <button
          type="button"
          onClick={() => download(data.name + ".md", new Blob([editor.getMarkdown()], { type: "text/markdown" }))}
        >
          Download Markdown
        </button>
        <button type="button" onClick={() => window.print()}>
          Print / PDF
        </button>
      </div>
      <section className="paperdesk">
        <article>
          <h1>{data.name}</h1>
          <EditorContent editor={editor} />
        </article>
      </section>
    </AttachmentContext.Provider>
  );
}
