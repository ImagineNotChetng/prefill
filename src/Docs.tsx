import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Icon, type IconName } from "../icons";
import { download, type Data } from "./storage";
import { docxBlob } from "./docx";

const extensions = [
  StarterKit.configure({ link: { openOnClick: false } }),
  TableKit,
  Markdown,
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

export function Docs({ data, change }: { data: Data; change: (data: Data) => void }) {
  const [outline, toggle] = useState(() => window.innerWidth > 760);
  const [link, setLink] = useState<string | null>(null);
  const linkSelection = useRef<{ from: number; to: number } | null>(null);
  const [, refresh] = useState(0);
  const editor = useEditor({
    extensions,
    content: data.document ?? data.body ?? "",
    contentType: data.document ? "json" : "markdown",
    editorProps: { attributes: { class: "page-body prose-placeholder", "aria-label": "Document body" } },
    onUpdate: ({ editor }) => change({ ...data, body: undefined, document: editor.getJSON() }),
  });
  useEffect(() => {
    if (!editor) return;
    const update = () => refresh((n) => n + 1);
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);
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
  return (
    <>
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
    </>
  );
}

/** Read-only renderer for a shared document link. */
export function DocsView({ data }: { data: { name: string; document?: JSONContent; body?: string } }) {
  const editor = useEditor({
    extensions,
    editable: false,
    content: data.document ?? data.body ?? "",
    contentType: data.document ? "json" : "markdown",
    editorProps: { attributes: { class: "page-body", "aria-label": "Document body" } },
  });
  if (!editor) return null;
  return (
    <>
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
    </>
  );
}
