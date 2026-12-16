import { useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import { TableKit } from "@tiptap/extension-table";
import { Icon, type IconName } from "../icons";
import { download, type Data } from "./storage";

const extensions = [StarterKit.configure({ link: { openOnClick: false } }), TableKit, Markdown];
export function markdown(data: Data) {
  return data.document ? new MarkdownManager({ extensions }).serialize(data.document) : (data.body ?? "");
}

function Tool({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

export function Docs({ data, change }: { data: Data; change: (data: Data) => void }) {
  const [outline, toggle] = useState(() => window.innerWidth > 760);
  const editor = useEditor({
    extensions,
    content: data.document ?? data.body ?? "",
    contentType: data.document ? "json" : "markdown",
    editorProps: { attributes: { class: "page-body", "aria-label": "Document body" } },
    onUpdate: ({ editor }) => change({ ...data, body: undefined, document: editor.getJSON() }),
  });
  if (!editor) return null;
  const headings: { text: string; pos: number; level: number }[] = [];
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name === "heading") headings.push({ text: n.textContent, pos, level: n.attrs.level });
  });
  const chain = () => editor.chain().focus();
  return (
    <>
      <div className="tools doc-tools" role="group" aria-label="Document tools" onMouseDown={(e) => e.preventDefault()}>
        <Tool icon="sidebar" label="Outline" onClick={() => toggle(!outline)} />
        <Tool icon="undo" label="Undo" onClick={() => chain().undo().run()} />
        <Tool icon="redo" label="Redo" onClick={() => chain().redo().run()} />
        {([1, 2, 3] as const).map((level) => (
          <Tool key={level} icon={`h${level}`} label={`Heading ${level}`} onClick={() => chain().toggleHeading({ level }).run()} />
        ))}
        <Tool icon="bold" label="Bold" onClick={() => chain().toggleBold().run()} />
        <Tool icon="italic" label="Italic" onClick={() => chain().toggleItalic().run()} />
        <Tool icon="underline" label="Underline" onClick={() => chain().toggleUnderline().run()} />
        <Tool icon="bullets" label="Bulleted list" onClick={() => chain().toggleBulletList().run()} />
        <Tool icon="numbered" label="Numbered list" onClick={() => chain().toggleOrderedList().run()} />
        <Tool icon="quote" label="Quote" onClick={() => chain().toggleBlockquote().run()} />
        <Tool
          icon="link"
          label="Link"
          onClick={() => {
            const href = prompt("Link address", editor.getAttributes("link").href ?? "https://");
            if (href === "") chain().unsetLink().run();
            else if (href && /^https?:\/\//i.test(href)) chain().setLink({ href }).run();
          }}
        />
        <Tool icon="table" label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <Tool icon="addRow" label="Add row below" onClick={() => chain().addRowAfter().run()} />
        <Tool icon="addColumn" label="Add column after" onClick={() => chain().addColumnAfter().run()} />
        <Tool icon="removeTable" label="Remove table" onClick={() => chain().deleteTable().run()} />
        <button onClick={() => download(data.name + ".md", new Blob([editor.getMarkdown()], { type: "text/markdown" }))}>
          Markdown ↓
        </button>
        <button onClick={() => window.print()}>Print / PDF</button>
      </div>
      <section className="paperdesk">
        {outline && (
          <aside className="docoutline">
            <small>OUTLINE</small>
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
          <h1>{data.name}</h1>
          <EditorContent editor={editor} />
        </article>
      </section>
    </>
  );
}
