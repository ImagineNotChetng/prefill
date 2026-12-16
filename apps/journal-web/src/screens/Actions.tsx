import { useState } from "react";
import { localDay, pageDate, usage } from "../journal/look";
import { destinationError } from "../journal/entries";
import type { Journals } from "../journal/store";
import { Dialog } from "./Dialog";
import { ExportAll } from "./Settings";
import { journalTitle } from "./Sidebar";
import { burstOn } from "../celebrate";

export type Action = { kind: "journal" | "entry" | "trash"; id: string };
export function Actions({
  action,
  store,
  close,
  open,
  browse,
  details,
  home,
  today,
  trashed,
}: {
  action: Action;
  store: Journals;
  close: () => void;
  open: (id: string, day: string) => void;
  browse: (id: string) => void;
  details: (id: string) => void;
  home: () => void;
  today: (id: string) => void;
  trashed: (id: string) => void;
}) {
  const page = action.kind === "entry" ? store.pages.find((p) => p.id === action.id) : undefined;
  const journal = store.journals.find((j) => j.id === (page?.data.journal ?? action.id));
  const [mode, setMode] = useState<"menu" | "Move" | "Copy" | "Rename" | "Delete" | "Export">("menu");
  const [name, setName] = useState(journal?.data.name ?? "");
  const [day, setDay] = useState(page?.data.day ?? "");
  const [target, setTarget] = useState(journal?.id ?? "");
  const [conflict, setConflict] = useState("");
  const [permanent, setPermanent] = useState("");
  const date = localDay(new Date());
  if (action.kind === "trash")
    return (
      <Dialog title="Trash" close={close}>
        <p className="p-4 text-muted">{store.trash.length ? "Items stay encrypted and use storage until you permanently delete them." : "Trash is empty."}</p>
        {store.trash.map((item) => (
          <div key={item.id} className="space-y-2 border-t border-hair p-4">
            <strong className="block break-words">
              {item.data.type === "journal" ? journalTitle(item.data) : item.data.day + " · " + item.data.body.slice(0, 45)}
            </strong>
            {permanent === item.id ? (
              <>
                <p>Delete permanently, including any unshared files? This can’t be undone.</p>
                <button className="action" onClick={() => setPermanent("")}>
                  Cancel
                </button>{" "}
                <button
                  className="action primary"
                  onClick={() => {
                    setPermanent("");
                    void store.purge(item.id);
                  }}
                >
                  Delete forever
                </button>
              </>
            ) : (
              <>
                <button
                  className="action"
                  onClick={() => {
                    if (store.restore(item.id) && item.data.type === "page") {
                      setConflict(item.id);
                      setTarget(item.data.journal);
                      setDay(item.data.day);
                    } else setConflict("");
                  }}
                >
                  Restore
                </button>{" "}
                <button className="action" onClick={() => setPermanent(item.id)}>
                  Delete permanently
                </button>
              </>
            )}
            {conflict === item.id && (
              <form
                className="grid gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!store.restore(item.id, target, day)) setConflict("");
                }}
              >
                <label>
                  Restore to
                  <select value={target} onChange={(e) => setTarget(e.target.value)}>
                    {store.journals.map((j) => (
                      <option key={j.id} disabled={!!j.data.shelved} value={j.id}>
                        {journalTitle(j.data)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Restore date
                  <input type="date" max={date} required value={day} onChange={(e) => setDay(e.target.value)} />
                </label>
                <p role="alert">
                  {destinationError(
                    store.journals.find((j) => j.id === target),
                    day,
                    date,
                    store.pages,
                  )}
                </p>
                <button className="action primary">Restore here</button>
              </form>
            )}
          </div>
        ))}
      </Dialog>
    );
  if (!journal || (action.kind === "entry" && !page)) return null;
  const id = journal.id;
  const title = page ? `${pageDate(page.data.day)} ${page.data.day.slice(0, 4)}` : journalTitle(journal.data);
  const used = usage(id, store.pages).used;
  const issue = destinationError(
    store.journals.find((j) => j.id === target),
    day,
    date,
    store.pages,
    mode === "Move" ? page?.id : undefined,
  );
  const run = (fn: () => void) => {
    close();
    fn();
  };
  return (
    <Dialog title={mode === "menu" ? title : mode + " " + (page ? "entry" : "journal")} close={close}>
      {mode === "menu" ? (
        <>
          {page ? (
            <>
              <button
                className="choice"
                onClick={(e) => {
                  if (!page.data.starred) burstOn(e.currentTarget, { count: 18, distance: 48, size: 4 });
                  run(() => store.star(page.id));
                }}
              >
                {page.data.starred ? "Unstar entry" : "Star entry"}
              </button>
              {!journal.data.shelved && (
                <button className="choice" onClick={() => setMode("Move")}>
                  Change date or move to another journal
                </button>
              )}
              <button className="choice" onClick={() => setMode("Copy")}>
                Copy entry
              </button>
            </>
          ) : (
            <>
              <p className="border-b border-hair px-4 py-3 text-xs text-muted">
                {used} {journal.data.pages ? "of " + journal.data.pages : ""} pages used.{" "}
                {journal.data.shelved ? "On the shelf · read only" : journal.data.pages ? "A new volume starts when this one fills up." : "Endless journal"}
              </p>
              {!journal.data.shelved && (
                <button className="choice" onClick={() => run(() => today(id))}>
                  Write today’s entry
                </button>
              )}
              <button className="choice" onClick={() => run(() => browse(id))}>
                Browse entries
              </button>
              <button className="choice" onClick={() => setMode("Rename")}>
                Rename journal
              </button>
              <button className="choice" onClick={() => run(() => details(id))}>
                Appearance and journal settings
              </button>
              <button
                className="choice"
                onClick={() =>
                  run(() => {
                    store.editJournal(id, { shelved: journal.data.shelved ? undefined : Date.now() });
                    home();
                  })
                }
              >
                {journal.data.shelved ? "Restore to desk" : "Move to shelf"}
              </button>
            </>
          )}
          <button className="choice" onClick={() => setMode("Export")}>
            Export {page ? "entry" : "journal"}
          </button>
          {(!page || !journal.data.shelved) && (
            <button className="choice danger border-t border-hair" onClick={() => setMode("Delete")}>
              Delete {page ? "entry" : "journal"}
            </button>
          )}
        </>
      ) : mode === "Export" ? (
        <div className="px-4">
          <ExportAll store={store} journal={id} day={page?.data.day} />
        </div>
      ) : mode === "Delete" ? (
        <div className="space-y-4 p-4">
          <p>
            Move “{title}”{!page ? ` and its ${used} written days` : ""} to Trash? You can restore it later.
          </p>
          <div className="flex justify-end gap-2">
            <button className="action" onClick={close}>
              Cancel
            </button>
            <button
              className="action danger"
              onClick={() =>
                run(() => {
                  trashed(action.id);
                  home();
                })
              }
            >
              Move to trash
            </button>
          </div>
        </div>
      ) : mode === "Rename" ? (
        <form
          className="grid gap-4 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) run(() => store.editJournal(id, { name: name.trim() }));
          }}
        >
          <label>
            Journal name
            <input data-focus value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="action primary" disabled={!name.trim()}>
            Save name
          </button>
        </form>
      ) : (
        <form
          className="grid gap-4 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!issue && page && store.relocate(page.id, target, day, mode === "Copy")) run(() => open(target, day));
          }}
        >
          <label>
            Journal
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {store.journals.map((j) => (
                <option key={j.id} disabled={!!j.data.shelved} value={j.id}>
                  {journalTitle(j.data)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Entry date
            <input type="date" max={date} required value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          {issue && <p role="alert">{issue}</p>}
          <button className="action primary" disabled={!!issue}>
            {mode} entry
          </button>
        </form>
      )}
    </Dialog>
  );
}
