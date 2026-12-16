import { memo, useEffect, useRef, useState } from "react";
import { IronCalc, init, darkThemeVariables } from "@ironcalc/workbook";
import type { Model } from "@ironcalc/wasm-xlsx";
import "@ironcalc/workbook/style.css";
import { addView, encode, initialize, openWorkbook, sheetValues, type WorkbookData } from "./workbook";
import { csv } from "./grid";
import { download } from "./storage";
import { burstOn } from "../celebrate";

function palette() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue("--" + name).trim();
  const ink = token("color-ink"),
    paper = token("color-paper"),
    side = token("color-side"),
    line = token("color-hair");
  return {
    ...(style.colorScheme === "dark" ? darkThemeVariables : {}),
    "--typography-font-family": token("font-sans"),
    "--typography-font-size": "13px",
    "--palette-common-white": paper,
    "--palette-primary-main": ink,
    "--palette-primary-dark": ink,
    "--palette-primary-light": line,
    "--palette-primary-contrast-text": paper,
    "--palette-surface-elevated": paper,
    "--palette-surface-elevated-border": line,
    "--palette-input-background": paper,
    "--palette-input-border": line,
    "--palette-sheet-header-background": side,
    "--palette-sheet-header-corner-background": side,
    "--palette-sheet-header-text-color": token("color-muted"),
    "--palette-sheet-header-border-color": line,
    "--palette-sheet-header-selected-background": ink,
    "--palette-sheet-header-full-selected-background": ink,
    "--palette-sheet-header-selected-color": paper,
    "--palette-sheet-grid-color": line,
    "--palette-sheet-default-text-color": ink,
    "--palette-sheet-outline-color": ink,
    "--palette-sheet-outline-editing-color": ink,
    "--palette-sheet-outline-background-color": ink + "12",
    "--palette-sheet-default-cell-font-family": token("font-sans"),
    "--palette-sheet-header-font": "12px " + token("font-mono"),
  };
}

// Keep the canvas and its editing state stable across autosaves and usage updates.
const Canvas = memo(function Canvas({ model, canEdit = true }: { model: Model; canEdit?: boolean }) {
  const [root, mount] = useState<HTMLDivElement | null>(null);
  const [theme, setTheme] = useState(palette);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(palette()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={mount} className="sheet-canvas">
      {root && <IronCalc model={model} rootContainer={root} themeVariables={theme} canEdit={canEdit} />}
    </div>
  );
});

export default function Sheets({
  data,
  change,
}: {
  data: WorkbookData & { name: string };
  change: (bytes: string) => void;
}) {
  const [model, setModel] = useState<Model>();
  const [revision, refresh] = useState(0);
  const [error, fail] = useState("");
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef(0);
  const initial = useRef(data);
  const save = useRef(change);
  save.current = change;
  function flash(text: string, target?: Element | null) {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 1800);
    if (target) burstOn(target, { count: 16, distance: 44, size: 4 });
  }
  useEffect(() => () => clearTimeout(noticeTimer.current), []);
  useEffect(() => {
    let closed = false;
    let book: Model | undefined;
    let dirty = false;
    function sync() {
      if (!book || closed) return;
      try {
        // The local edit queue encodes an empty list as one zero byte. Never transmit diffs.
        if (book.flushSendQueue().length > 1) dirty = true;
        if (dirty) {
          save.current(encode(book));
          dirty = false;
          fail("");
        }
      } catch {
        fail("Could not save the spreadsheet. Keep this tab open and export a copy.");
      }
    }
    const afterEdit = () => queueMicrotask(sync);
    // Capture edits before navigation, including keyboard saves and app switches.
    const events = ["keydown", "pointerdown", "beforeunload", "visibilitychange"];
    events.forEach((name) => window.addEventListener(name, sync, true));
    const edits = ["keyup", "click", "paste", "cut", "pointerup", "focusout"];
    edits.forEach((name) => window.addEventListener(name, afterEdit, true));
    const timer = window.setInterval(sync, 400);
    void initialize()
      .then(() => init())
      .then(() => {
        if (closed) return;
        book = openWorkbook(initial.current);
        book.flushSendQueue();
        setModel(book);
      })
      .catch(() => fail("Could not open this workbook. The saved file is unchanged."));
    return () => {
      closed = true;
      clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, sync, true));
      edits.forEach((name) => window.removeEventListener(name, afterEdit, true));
      book?.free();
    };
  }, []);
  if (!model) return <p role="status">{error || "Opening spreadsheet…"}</p>;
  function exportFile(format: "xlsx" | "csv") {
    if (!model) return;
    try {
      if (format === "xlsx") {
        download(
          data.name + ".xlsx",
          new Blob([new Uint8Array(model.toXlsx())], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
        );
      } else {
        const sheet = model.getSelectedSheet();
        download(
          model.getWorksheetsProperties()[sheet].name + ".csv",
          new Blob([csv(sheetValues(model, sheet))], { type: "text/csv" }),
        );
      }
    } catch {
      fail("Could not export this workbook. Try a smaller range or another format.");
    }
  }
  return (
    <>
      {error && (
        <div role="alert">
          {error}{" "}
          <button type="button" onClick={() => fail("")}>
            Dismiss
          </button>
        </div>
      )}
      <Canvas key={revision} model={model} />
      <div className="tools sheet-actions">
        <select
          value=""
          aria-label="Create a new linked sheet sorted or filtered from the selected rows"
          title="Select rows starting in the column to sort or match. Creates a new linked sheet; this sheet stays unchanged."
          onChange={(e) => {
            const action = e.target.value;
            if (action !== "ascending" && action !== "descending" && action !== "matching") return;
            try {
              addView(model, action);
              refresh((n) => n + 1);
              fail("");
              flash("Linked sheet created", e.currentTarget);
            } catch (err) {
              fail(err instanceof Error ? err.message : "Could not create the linked sheet.");
            }
          }}
        >
          <option value="" disabled>
            New linked sheet: sort/filter…
          </option>
          <optgroup label="Create a new linked sheet from the selected rows">
            <option value="ascending">New sheet: sort A → Z</option>
            <option value="descending">New sheet: sort Z → A</option>
            <option value="matching">New sheet: filter by active cell</option>
          </optgroup>
        </select>
        <button
          type="button"
          onClick={(e) => {
            exportFile("xlsx");
            flash("XLSX downloaded", e.currentTarget);
          }}
        >
          Export XLSX
        </button>
        <button
          type="button"
          title="Active sheet only, values without formatting or formulas"
          aria-label="Export active sheet values only as CSV, without formatting or formulas"
          onClick={(e) => {
            exportFile("csv");
            flash("CSV downloaded", e.currentTarget);
          }}
        >
          Export values · CSV
        </button>
        <span className="sheet-toast" role="status" aria-live="polite">
          {notice}
        </span>
      </div>
    </>
  );
}

/** Read-only viewer for a shared spreadsheet link. */
export function SheetsView({ data }: { data: WorkbookData & { name: string } }) {
  const [model, setModel] = useState<Model>();
  const [error, fail] = useState("");
  useEffect(() => {
    let closed = false;
    let book: Model | undefined;
    void initialize()
      .then(() => init())
      .then(() => {
        if (closed) return;
        book = openWorkbook(data);
        book.flushSendQueue();
        setModel(book);
      })
      .catch(() => fail("Could not open this workbook."));
    return () => {
      closed = true;
      book?.free();
    };
  }, []);
  if (!model) return <p role="status">{error || "Opening spreadsheet…"}</p>;
  function exportFile(format: "xlsx" | "csv") {
    if (!model) return;
    try {
      if (format === "xlsx") {
        download(
          data.name + ".xlsx",
          new Blob([new Uint8Array(model.toXlsx())], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
        );
      } else {
        const sheet = model.getSelectedSheet();
        download(
          model.getWorksheetsProperties()[sheet].name + ".csv",
          new Blob([csv(sheetValues(model, sheet))], { type: "text/csv" }),
        );
      }
    } catch {
      fail("Could not export this workbook.");
    }
  }
  return (
    <>
      {error && (
        <div role="alert">
          {error}{" "}
          <button type="button" onClick={() => fail("")}>
            Dismiss
          </button>
        </div>
      )}
      <div className="tools sheet-actions sheet-view-actions">
        <span className="view-badge">Read only</span>
        <button type="button" onClick={() => exportFile("xlsx")}>
          Download XLSX
        </button>
        <button type="button" onClick={() => exportFile("csv")}>
          Download values · CSV
        </button>
      </div>
      <Canvas model={model} canEdit={false} />
    </>
  );
}
