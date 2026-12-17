import { Extension, ReactRenderer, type Editor, type Range } from "@tiptap/react";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Icon, type IconName } from "../icons";

export type DrawingChoice = { id: string; title: string };
export type DrawingSource = { list: () => DrawingChoice[]; create: () => string };
export type Cmd = { icon: IconName; title: string; keywords: string; hint?: string; run: (e: Editor, r: Range) => void };

const line = (e: Editor, r: Range) => e.chain().focus().deleteRange(r);

/** What `/` offers. Typing after the slash filters by title and keywords. */
export const COMMANDS: Cmd[] = [
  { icon: "lines", title: "Text", keywords: "paragraph plain normal", run: (e, r) => line(e, r).setParagraph().run() },
  { icon: "h1", title: "Heading 1", keywords: "title h1 large", hint: "#", run: (e, r) => line(e, r).setHeading({ level: 1 }).run() },
  { icon: "h2", title: "Heading 2", keywords: "subtitle h2 medium", hint: "##", run: (e, r) => line(e, r).setHeading({ level: 2 }).run() },
  { icon: "h3", title: "Heading 3", keywords: "h3 small", hint: "###", run: (e, r) => line(e, r).setHeading({ level: 3 }).run() },
  { icon: "list-ul", title: "Bullet list", keywords: "unordered ul points", hint: "-", run: (e, r) => line(e, r).toggleBulletList().run() },
  { icon: "list-ol", title: "Numbered list", keywords: "ordered ol steps", hint: "1.", run: (e, r) => line(e, r).toggleOrderedList().run() },
  { icon: "tasks", title: "To-do list", keywords: "task checkbox check todo", hint: "[ ]", run: (e, r) => line(e, r).toggleTaskList().run() },
  { icon: "quote", title: "Quote", keywords: "blockquote cite", hint: ">", run: (e, r) => line(e, r).toggleBlockquote().run() },
  { icon: "code-block", title: "Code block", keywords: "code snippet pre", hint: "```", run: (e, r) => line(e, r).toggleCodeBlock().run() },
  { icon: "rule", title: "Divider", keywords: "line rule hr separator", hint: "---", run: (e, r) => line(e, r).setHorizontalRule().run() },
];

const filter = (query: string, source: DrawingSource | null) => {
  const q = query.trim().toLowerCase();
  const insert = (id: string) => (e: Editor, r: Range) => line(e, r).insertContent([{ type: "drawing", attrs: { id } }, { type: "paragraph" }]).run();
  const drawings: Cmd[] = source
    ? [
        { icon: "canvas", title: "New drawing", keywords: "canvas whiteboard sketch diagram draw", run: (e, r) => insert(source.create())(e, r) },
        ...source.list().map((d): Cmd => ({ icon: "canvas", title: `Drawing: ${d.title || "Untitled drawing"}`, keywords: "embed canvas", run: insert(d.id) })),
      ]
    : [];
  const COMMANDS_ALL = [...COMMANDS, ...drawings];
  if (!q) return COMMANDS_ALL.slice(0, 14);
  return COMMANDS_ALL.filter((c) => c.title.toLowerCase().includes(q) || c.keywords.includes(q)).sort(
    (a, b) => Number(b.title.toLowerCase().startsWith(q)) - Number(a.title.toLowerCase().startsWith(q)),
  );
};

type ListHandle = { onKeyDown: (p: SuggestionKeyDownProps) => boolean };

const List = forwardRef<ListHandle, SuggestionProps<Cmd, Cmd>>(function List({ items, command }, ref) {
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAt(0);
  }, [items]);
  useEffect(() => {
    const el = box.current?.querySelector(`[data-i="${at}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [at]);
  useImperativeHandle(ref, () => ({
    onKeyDown({ event }) {
      if (!items.length) return false;
      if (event.key === "ArrowDown") return setAt((i) => (i + 1) % items.length), true;
      if (event.key === "ArrowUp") return setAt((i) => (i - 1 + items.length) % items.length), true;
      if (event.key === "Enter" || event.key === "Tab") return command(items[at]), true;
      return false;
    },
  }));
  if (!items.length) return null;
  return (
    <div role="listbox" aria-label="Insert" style={{ filter: "drop-shadow(3px 3px 0 var(--color-ink))" }} className="enter w-[260px]">
      <div className="notch-sm bg-ink p-[1px]">
        <div ref={box} className="notch-sm max-h-[320px] overflow-y-auto bg-paper py-1">
          {items.map((c, i) => (
            <button
              key={c.title}
              data-i={i}
              role="option"
              aria-selected={i === at}
              // keep the caret in the page: a press must not take focus
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setAt(i)}
              onClick={() => command(c)}
              className={`flex h-9 w-full items-center gap-3 px-3 text-left text-[13.5px] ${i === at ? "bg-ink text-paper" : ""}`}
            >
              <Icon name={c.icon} />
              <span className="flex-1">{c.title}</span>
              {c.hint && <span className="font-mono text-[11px] opacity-60">{c.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});

/** Put the popup under the caret, or above it when there is no room below. */
function place(el: HTMLElement, rect: (() => DOMRect | null) | null | undefined) {
  const r = rect?.();
  if (!r) return;
  el.style.position = "fixed";
  el.style.zIndex = "50";
  const h = el.offsetHeight;
  const below = r.bottom + 6;
  el.style.top = `${below + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : below}px`;
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 268))}px`;
}

/** The popup list shared by `/` and `[[`. */
export const renderList = () => {
  let view: ReactRenderer<ListHandle, SuggestionProps<Cmd, Cmd>> | null = null;
  const close = () => {
    view?.element.remove();
    view?.destroy();
    view = null;
  };
  return {
    onStart: (p: SuggestionProps<Cmd, Cmd>) => {
      view = new ReactRenderer(List, { props: p, editor: p.editor });
      document.body.appendChild(view.element);
      requestAnimationFrame(() => view && place(view.element, p.clientRect));
    },
    onUpdate: (p: SuggestionProps<Cmd, Cmd>) => {
      view?.updateProps(p);
      requestAnimationFrame(() => view && place(view.element, p.clientRect));
    },
    onKeyDown: (p: SuggestionKeyDownProps) => {
      if (p.event.key === "Escape") return close(), true;
      return view?.ref?.onKeyDown(p) ?? false;
    },
    onExit: close,
  };
};

export const SlashCommand = Extension.create<{ drawings: DrawingSource | null }>({
  name: "slashCommand",
  addOptions: () => ({ drawings: null }),
  addProseMirrorPlugins() {
    return [
      Suggestion<Cmd, Cmd>({
        editor: this.editor,
        char: "/",
        // never inside a code block, where a slash is just a slash
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }) => filter(query, this.options.drawings),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: renderList,
      }),
    ];
  },
});
