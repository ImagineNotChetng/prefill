import { useEffect, useRef, useState } from "react";
import { TaskDialog } from "./TaskDialog";
import { sectionOf } from "./views";
import type { Entry, List, Section, Task } from "./types";

type Action = "options" | "rename" | "add" | "delete";
type Undo = { list: string; section: Section; index: number; destination: string | null; tasks: Set<string> };
const item = "block min-h-11 w-full px-4 text-left text-sm hover:bg-paper disabled:text-off";
export function useColumns(
  list: Entry<List> | undefined,
  tasks: Entry<Task>[],
  editList: (id: string, patch: Partial<List>) => void,
  editTask: (id: string, patch: Partial<Task>) => void,
  addTask: (id: string | null) => void,
) {
  const [dialog, setDialog] = useState<{ action: Action; id: string | null; list: string } | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [name, setName] = useState("");
  const [destination, setDestination] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    setDialog(null);
    setUndo(null);
  }, [list?.id]);
  const sections = list?.data.sections ?? [];
  const board = list?.data.layout === "board";
  const noun = board ? "column" : "section";
  const records = list ? tasks.filter((t) => t.data.list === list.id) : [];
  const open = (action: Action, id: string | null = null) => {
    if (!list) return;
    setDialog({ action, id, list: list.id });
    setName(action === "add" ? "" : (sections.find((x) => x.id === id)?.name ?? "Tasks"));
    setDestination(sections.find((x) => x.id !== id)?.id ?? null);
  };
  const close = () => setDialog(null);
  const focusName = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (dialog?.action === "add" || dialog?.action === "rename") {
      focusName.current?.focus();
      focusName.current?.select();
    }
  }, [dialog]);
  const reveal = (id: string) => requestAnimationFrame(() => document.getElementById("section-" + id)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  const save = (next: Section[]) => {
    if (!list) return;
    // Tasks without an explicit section belong to the original first column.
    if (sections.length && next[0]?.id !== sections[0].id && next.some((x) => x.id === sections[0].id)) {
      for (const t of records)
        if (t.data.section !== sections[0].id && sectionOf(t.data, sections) === sections[0].id) editTask(t.id, { section: sections[0].id });
    }
    editList(list.id, { sections: next });
    close();
  };
  const move = (id: string, index: number) => {
    const from = sections.findIndex((x) => x.id === id);
    if (from < 0 || index < 0 || index >= sections.length) return;
    const next = sections.slice();
    next.splice(index, 0, ...next.splice(from, 1));
    save(next);
    reveal(id);
  };
  const index = sections.findIndex((x) => x.id === dialog?.id);
  const active = sections[index];
  const others = sections.filter((x) => x.id !== active?.id);
  const affected = dialog?.action === "delete" ? records.filter((t) => sectionOf(t.data, sections) === active?.id) : [];
  const target = others.find((x) => x.id === destination)?.id ?? others[0]?.id ?? null;
  function remove() {
    if (!list || !active) return;
    for (const t of affected) editTask(t.id, { section: target });
    save(others);
    setUndo({ list: list.id, section: active, index, destination: target, tasks: new Set(affected.map((t) => t.id)) });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setUndo(null), 8000);
  }
  function restore() {
    if (!undo || undo.list !== list?.id || sections.some((x) => x.id === undo.section.id)) return;
    const next = sections.slice();
    next.splice(undo.index, 0, undo.section);
    save(next);
    for (const t of records) if (undo.tasks.has(t.id) && t.data.section === undo.destination) editTask(t.id, { section: undo.section.id });
    setUndo(null);
    reveal(undo.section.id);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const made = { id: active?.id ?? crypto.randomUUID(), name: name.trim() };
    if (dialog?.action === "add") save([...(sections.length ? sections : board || records.length ? [{ id: crypto.randomUUID(), name: "Tasks" }] : []), made]);
    else save(active ? sections.map((x) => (x.id === made.id ? made : x)) : [made]);
    reveal(made.id);
  }
  const label =
    dialog?.action === "add" ? "Add " + noun : dialog?.action === "rename" ? "Rename " + noun : dialog?.action === "delete" ? "Delete " + noun : name;
  const overlay = (
    <>
      {dialog && dialog.list === list?.id && (!dialog.id || active) && (
        <TaskDialog label={label} onClose={close}>
          <div className="flex items-center justify-between border-b border-hair px-4 py-2">
            <h2 className="truncate font-semibold">{label}</h2>
            <button className="size-10 shrink-0 text-xl" aria-label="Close" onClick={close}>
              ×
            </button>
          </div>
          {dialog.action === "options" ? (
            <div className="py-1">
              <button className={item} onClick={() => open("rename", dialog.id)}>
                Rename {noun}
              </button>
              <button
                className={item}
                onClick={() => {
                  close();
                  addTask(dialog.id);
                }}
              >
                Add task
              </button>
              {sections.length > 1 && (
                <>
                  <button className={item} disabled={index <= 0} onClick={() => move(active.id, index - 1)}>
                    Move {board ? "left" : "up"}
                  </button>
                  <button className={item} disabled={index === sections.length - 1} onClick={() => move(active.id, index + 1)}>
                    Move {board ? "right" : "down"}
                  </button>
                </>
              )}
              {active ? (
                <button className={item + " border-t border-hair"} onClick={() => open("delete", dialog.id)}>
                  Delete {noun}
                </button>
              ) : (
                <p className="px-4 py-2 text-sm text-muted">Tasks without a section appear here. Rename this column to organize them.</p>
              )}
            </div>
          ) : (
            <form
              className="space-y-4 p-4 text-sm"
              onSubmit={
                dialog.action === "delete"
                  ? (e) => {
                      e.preventDefault();
                      remove();
                    }
                  : submit
              }
            >
              {dialog.action === "delete" ? (
                <>
                  <p className="break-words">
                    Delete “{active.name}”?{" "}
                    {affected.length
                      ? `${affected.length} ${affected.length === 1 ? "task" : "tasks"} will be kept${!target ? " in this list without a section" : ""}.`
                      : "It’s empty."}
                  </p>
                  {!!affected.length && target && (
                    <label className="block">
                      Move tasks to
                      <select
                        aria-label="Move tasks to"
                        className="mt-1 block h-11 w-full border border-ink bg-card px-2"
                        value={target}
                        onChange={(e) => setDestination(e.target.value)}
                      >
                        {others.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              ) : (
                <input
                  ref={focusName}
                  aria-label={noun + " name"}
                  placeholder="Name"
                  className="h-11 w-full border border-ink px-3 text-base"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
              <div className="flex justify-end gap-2">
                <button type="button" className="nbtn" onClick={close}>
                  Cancel
                </button>
                <button className="nbtn solid" disabled={dialog.action !== "delete" && !name.trim()}>
                  {dialog.action === "rename" ? "Save" : label}
                </button>
              </div>
            </form>
          )}
        </TaskDialog>
      )}
      {undo && undo.list === list?.id && (
        <div role="status" className="fixed bottom-24 left-1/2 z-30 flex max-w-[90vw] -translate-x-1/2 items-center gap-4 bg-ink px-4 py-3 text-sm text-paper">
          <span className="truncate">Deleted “{undo.section.name}”</span>
          <button className="underline" onClick={restore}>
            Undo
          </button>
        </div>
      )}
    </>
  );
  return {
    open,
    move,
    overlay,
    options: (section: Section | null) => (
      <button
        className="grid size-9 shrink-0 place-items-center text-sm text-ink hover:bg-hair max-md:size-11"
        aria-label={`Options for ${section?.name ?? "Tasks"}`}
        onClick={() => open("options", section?.id)}
      >
        •••
      </button>
    ),
  };
}
export type ColumnControls = ReturnType<typeof useColumns>;
