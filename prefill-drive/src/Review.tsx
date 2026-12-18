import { useEffect, useState } from "react";
import { BASE } from "../base";
import { formatBytes } from "../format";

type Row = { key: string; bytes: number; class: number; keep: boolean; remove: boolean };
export function Review({ names, limit }: { names: Map<string, string>; limit: number }) {
  const [rows, set] = useState<Row[]>([]),
    [checked, check] = useState(new Set<string>()),
    [status, say] = useState("Loading…");
  async function load(keep?: string[]) {
    try {
      const r = await fetch(
        BASE + "api/account/cleanup",
        keep ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keep }) } : {},
      );
      if (!r.ok) throw Error();
      const data: Row[] = await r.json();
      set(data);
      check(new Set(data.filter((i) => i.keep).map((i) => i.key)));
      say(keep ? "Selection saved." : "");
    } catch {
      say("Inventory unavailable. Finish pending uploads or refresh and try again.");
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const total = rows.filter((i) => checked.has(i.key)).reduce((n, i) => n + i.bytes, 0);
  let used = rows.reduce((n, i) => n + i.bytes, 0);
  return (
    <>
      <h2>Review cleanup</h2>
      <p>
        Check items to keep. Unchecked items are removed in the order shown until your account fits. Check linked attachments
        separately.
      </p>
      <p>
        {formatBytes(total)} selected of {formatBytes(limit)}
      </p>
      <button className="solid" disabled={total > limit || !rows.length} onClick={() => void load([...checked])}>
        Save selection
      </button>
      <p role="status">{status}</p>
      {rows.map((row) => {
        const removing = !checked.has(row.key) && used > limit;
        if (removing) used -= row.bytes;
        return (
          <label key={row.key} className="flex gap-3 items-center border-b border-hair py-3">
            <input
              type="checkbox"
              checked={checked.has(row.key)}
              onChange={(e) => {
                const next = new Set(checked);
                if (e.target.checked) next.add(row.key);
                else next.delete(row.key);
                check(next);
                say("Unsaved changes");
              }}
            />
            <span className="flex-1 truncate">{names.get(row.key) ?? row.key}</span>
            <code>{formatBytes(row.bytes)}</code>
            <span>{removing ? "Remove" : "Keep"}</span>
          </label>
        );
      })}
    </>
  );
}
