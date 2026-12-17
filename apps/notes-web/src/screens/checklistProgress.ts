import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";

const KEY = new PluginKey("checklistProgress");

/** A small pixel progress chip that sits after a heading whose next block is a checklist. */
function chip(done: number, total: number): HTMLElement {
  const el = document.createElement("span");
  el.className = "task-progress" + (done === total ? " done" : "");
  el.contentEditable = "false";
  el.setAttribute("aria-label", `${done} of ${total} checklist items done`);
  const bar = document.createElement("span");
  bar.className = "tp-bar";
  const shown = Math.min(total, 8);
  const filled = done >= total ? shown : Math.round((done / total) * shown);
  for (let i = 0; i < shown; i++) {
    const s = document.createElement("i");
    if (i < filled) s.className = "on";
    bar.append(s);
  }
  el.append(bar, document.createTextNode(`${done}/${total}`));
  return el;
}

function build(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.forEach((node, offset, index) => {
    if (node.type.name !== "heading") return;
    const after = doc.child(index + 1);
    if (!after || after.type.name !== "taskList") return;
    let total = 0;
    let done = 0;
    after.descendants((n) => {
      if (n.type.name === "taskItem") {
        total++;
        if (n.attrs.checked) done++;
      }
    });
    if (!total) return;
    decos.push(
      Decoration.widget(offset + node.nodeSize - 1, () => chip(done, total), {
        side: 1,
        key: `tp-${offset}-${done}-${total}`,
        ignoreSelection: true,
      }),
    );
  });
  return DecorationSet.create(doc, decos);
}

/** Shows `done/total` beside headings that introduce a checklist, updating as boxes are ticked. */
export const ChecklistProgress = Extension.create({
  name: "checklistProgress",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: KEY,
        state: {
          init: (_cfg, { doc }) => build(doc),
          apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return KEY.getState(state);
          },
        },
      }),
    ];
  },
});
