import { useRef } from "react";
import { Sash } from "../Sash";
import { focusedLeaf, leaves, type Node, type Split } from "../notes/workspace";
import { Group, type GroupCtx } from "./Group";

const MIN_W = 220; // px a pane may not shrink below
const MIN_H = 140;

function Pane({ node, ctx }: { node: Node; ctx: GroupCtx }) {
  if (node.kind === "leaf") {
    const index = leaves(ctx.ws.root).findIndex((l) => l.id === node.id);
    return <Group leaf={node} index={index} ctx={ctx} />;
  }
  return <SplitPane node={node} ctx={ctx} />;
}

/**
 * Children sit side by side (or stacked) with a sash between each pair. While a sash is being
 * dragged the new sizes are written straight to the DOM, so the editors don't re-render on every
 * pixel; the layout is committed once when the drag ends.
 */
function SplitPane({ node, ctx }: { node: Split; ctx: GroupCtx }) {
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number[]; px: number; live: number[] | null } | null>(null);
  const row = node.dir === "row";

  const panes = () => [...(el.current?.children ?? [])].filter((c) => c.hasAttribute("data-pane")) as HTMLElement[];
  const apply = (sizes: number[]) => panes().forEach((p, i) => (p.style.flexGrow = String(sizes[i])));
  const commit = (sizes: number[]) => ctx.dispatch({ type: "resize", split: node.id, sizes });

  const begin = () => {
    const box = el.current;
    drag.current = { start: [...node.sizes], px: box ? (row ? box.clientWidth : box.clientHeight) : 1, live: null };
  };

  /** Move the sash after pane `i` by `px`, taking from one neighbour and giving to the other. */
  const shift = (base: number[], i: number, px: number, total: number): number[] => {
    const pair = base[i] + base[i + 1];
    const min = Math.min((row ? MIN_W : MIN_H) / total, pair / 2);
    const a = Math.max(min, Math.min(pair - min, base[i] + px / total));
    const sizes = [...base];
    sizes[i] = a;
    sizes[i + 1] = pair - a;
    return sizes;
  };

  return (
    <div ref={el} className={`flex min-h-0 min-w-0 flex-1 ${row ? "flex-row" : "flex-col"}`}>
      {node.children.map((child, i) => (
        <PaneSlot key={child.id}>
          {i > 0 && (
            <Sash
              vertical={row}
              label={row ? "Resize panes" : "Resize panes (vertical)"}
              value={node.sizes[i - 1] * 100}
              onStart={begin}
              onMove={(d) => {
                const g = drag.current;
                if (!g) return;
                g.live = shift(g.start, i - 1, d, g.px);
                apply(g.live);
              }}
              onEnd={() => {
                if (drag.current?.live) commit(drag.current.live);
                drag.current = null;
              }}
              onNudge={(d) => {
                const px = row ? (el.current?.clientWidth ?? 1) : (el.current?.clientHeight ?? 1);
                commit(shift(node.sizes, i - 1, d, px));
              }}
              onReset={() => {
                const s = [...node.sizes];
                const pair = s[i - 1] + s[i];
                s[i - 1] = s[i] = pair / 2;
                commit(s);
              }}
            />
          )}
          <div data-pane style={{ flex: `${node.sizes[i]} 1 0%` }} className="enter-fade flex min-h-0 min-w-0 overflow-hidden">
            <Pane node={child} ctx={ctx} />
          </div>
        </PaneSlot>
      ))}
    </div>
  );
}

/** A fragment that keeps its children as direct flex items of the split. */
function PaneSlot({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function Workspace({ ctx }: { ctx: GroupCtx }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {ctx.phone ? <Group leaf={focusedLeaf(ctx.ws)} index={0} ctx={ctx} /> : <Pane node={ctx.ws.root} ctx={ctx} />}
    </div>
  );
}
