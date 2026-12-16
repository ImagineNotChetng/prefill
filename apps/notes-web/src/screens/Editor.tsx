import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Formatting, type Tool } from "./Formatting";
import { useEffect, useRef, useState } from "react";
import { SlashCommand } from "./slash";
import { DrawingEmbed, DrawingsCtx, type DrawingsApi } from "./drawing";
import { Backlinks } from "./Backlinks";
import { DropFiles, FileEmbed, PageLink, PageLinkPicker } from "./embeds";
import type { Entry, Page } from "../notes/types";
import { burstOn } from "../celebrate";

export type EditorDrawings = DrawingsApi & { create: () => string; createPage: (title: string) => string };

export function Editor({ page, onChange, drawings }: { page: Entry<Page>; onChange: (patch: Partial<Pick<Page, "title" | "body">>) => void; drawings: EditorDrawings }) {
  const [tool, setTool] = useState<Tool | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const { body } = page.data;
  /** The markdown we last handed up, so we can tell our own edits from ones that arrive from elsewhere. */
  const emitted = useRef(body);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const drawingsRef = useRef(drawings);
  drawingsRef.current = drawings;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        // Only these schemes become live links; anything else (javascript:, data:) is refused.
        link: { openOnClick: false, autolink: true, protocols: ["http", "https", "mailto"], HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: "Write, or press / for commands" }),
      DrawingEmbed,
      FileEmbed,
      PageLink,
      DropFiles.configure({ add: (f) => drawingsRef.current.addFile(f), tooBig: (n) => alert(`${n === 1 ? "That file" : "Those files"} couldn't be added: empty, too large, or out of storage.`) }),
      PageLinkPicker.configure({
        pages: () => [...drawingsRef.current.pages.values()],
        self: () => page.id,
        create: (title) => drawingsRef.current.createPage(title),
      }),
      SlashCommand.configure({
        drawings: {
          list: () =>
            [...drawingsRef.current.pages.values()]
              .filter((p) => p.data.kind === "canvas")
              .sort((a, b) => b.data.updated - a.data.updated)
              .map((p) => ({ id: p.id, title: p.data.title })),
          create: () => drawingsRef.current.create(),
        },
      }),
      Markdown,
    ],
    content: body,
    contentType: "markdown",
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { "aria-label": "Page text", role: "textbox", "aria-multiline": "true", class: "page-body" },
    },
    onUpdate: ({ editor }) => {
      const md = editor.getMarkdown();
      emitted.current = md;
      onChangeRef.current({ body: md });
    },
  });

  // A change that came from another device (not from us) replaces the document.
  useEffect(() => {
    if (!editor || body === emitted.current) return;
    emitted.current = body;
    editor.commands.setContent(body, { contentType: "markdown", emitUpdate: false });
  }, [body, editor]);

  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !editor) return;
    placed.current = true;
    if (!page.data.title) title.current?.focus();
    else if (!page.data.body) editor.commands.focus("start");
  }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k" && editor.isFocused) {
        e.preventDefault();
        setTool("Web link");
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [editor]);

  return (
    <DrawingsCtx.Provider value={drawings}>
    {editor && <Formatting editor={editor} id={page.id} drawings={drawings} tool={tool} setTool={setTool}/>}
    <article
      className="enter-fade mx-auto max-w-[780px] px-6 pt-8 pb-16 sm:px-10 sm:pt-12"
      onClickCapture={(e) => {
        const target = e.target;
        if (target instanceof HTMLInputElement && target.type === "checkbox" && target.checked && target.closest('ul[data-type="taskList"]')) {
          burstOn(target, { count: 22, distance: 48, size: 4 });
        }
      }}
    >
      <input
        ref={title}
        aria-label="Page title"
        value={page.data.title}
        onChange={(e) => onChange({ title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            editor?.chain().focus("start").run();
          }
        }}
        placeholder="Untitled"
        className="w-full bg-transparent text-[32px] leading-tight font-semibold tracking-[-0.025em] outline-none placeholder:text-muted/50"
      />

      <EditorContent editor={editor} className="mt-5 min-h-[60dvh]" />
      <Backlinks id={page.id} pages={drawings.pages} open={drawings.open} />
    </article>
    </DrawingsCtx.Provider>
  );
}
