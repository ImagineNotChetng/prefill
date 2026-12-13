/**
 * The editor layout: a tree of split panes, each leaf a group of tabs. A split holds two or more
 * children laid out in a row or a column, with sizes that always add up to 1. Groups can be split
 * in either direction at any depth, like a code editor. Everything here is pure so it can be
 * tested without a browser.
 */
export type Leaf = {
  kind: "leaf";
  id: string;
  tabs: string[];
  active: string | null;
  /** Pinned tabs, always the first ones in `tabs`. */
  pinned: string[];
};
export type Split = { kind: "split"; id: string; dir: "row" | "col"; children: Node[]; sizes: number[] };
export type Node = Leaf | Split;
export type Workspace = {
  root: Node;
  focus: string;
  /** Page ids closed most recently first, for "reopen closed tab". */
  closed: string[];
};
export type Edge = "left" | "right" | "top" | "bottom";

export const MAX_GROUPS = 6;
const MAX_CLOSED = 20;
const MAX_DEPTH = 6;

export type Action =
  | { type: "open"; page: string; group?: string }
  | { type: "openSide"; page: string; id: string }
  | { type: "activate"; group: string; page: string }
  | { type: "focus"; group: string }
  | { type: "cycle"; delta: number }
  | { type: "nth"; n: number }
  | { type: "close"; group: string; page: string }
  | { type: "closeOthers"; group: string; page: string }
  | { type: "closeRight"; group: string; page: string }
  | { type: "closeAll"; group: string }
  | { type: "pin"; group: string; page: string; pinned: boolean }
  /** Put a page in a new group beside `group`. With `from` it is moved there, otherwise copied. */
  | { type: "split"; group: string; edge: Edge; id: string; page?: string; from?: string }
  | { type: "move"; page: string; from: string; to: string; index?: number }
  | { type: "resize"; split: string; sizes: number[] }
  | { type: "single" }
  | { type: "equalize" }
  | { type: "reopen" }
  | { type: "prune"; exists: Set<string> };

const emptyLeaf = (id: string): Leaf => ({ kind: "leaf", id, tabs: [], active: null, pinned: [] });

export function initialWorkspace(id: string): Workspace {
  return { root: emptyLeaf(id), focus: id, closed: [] };
}

// ── reading the tree

export function leaves(n: Node): Leaf[] {
  return n.kind === "leaf" ? [n] : n.children.flatMap(leaves);
}
export const findLeaf = (w: Workspace, id: string) => leaves(w.root).find((l) => l.id === id);
export const focusedLeaf = (w: Workspace): Leaf => findLeaf(w, w.focus) ?? leaves(w.root)[0];
export const activePage = (w: Workspace): string | null => focusedLeaf(w).active;
export const leafCount = (w: Workspace) => leaves(w.root).length;

// ── editing it

function mapLeaf(n: Node, id: string, fn: (l: Leaf) => Leaf): Node {
  if (n.kind === "leaf") return n.id === id ? fn(n) : n;
  return { ...n, children: n.children.map((c) => mapLeaf(c, id, fn)) };
}
const update = (w: Workspace, id: string, fn: (l: Leaf) => Leaf): Workspace => ({ ...w, root: mapLeaf(w.root, id, fn) });

/** Remove a tab, picking the neighbour as the new active tab if it was the active one. */
function without(l: Leaf, page: string): Leaf {
  const i = l.tabs.indexOf(page);
  if (i < 0) return l;
  const tabs = l.tabs.filter((t) => t !== page);
  const active = l.active === page ? (tabs[Math.min(i, tabs.length - 1)] ?? null) : l.active;
  return { ...l, tabs, active, pinned: l.pinned.filter((t) => t !== page) };
}

function withTab(l: Leaf, page: string, at?: number): Leaf {
  if (l.tabs.includes(page)) return { ...l, active: page };
  const afterActive = l.active ? l.tabs.indexOf(l.active) + 1 : l.tabs.length;
  const i = Math.min(l.tabs.length, Math.max(at ?? afterActive, l.pinned.length));
  const tabs = [...l.tabs];
  tabs.splice(i, 0, page);
  return { ...l, tabs, active: page };
}

const remember = (closed: string[], pages: string[]): string[] =>
  [...pages.slice().reverse(), ...closed.filter((p) => !pages.includes(p))].slice(0, MAX_CLOSED);

/** Drop empty groups, collapse splits with one child, merge splits of the same direction. */
function norm(n: Node): Node | null {
  if (n.kind === "leaf") return n.tabs.length ? n : null;
  const kids: Node[] = [];
  const sizes: number[] = [];
  n.children.forEach((c, i) => {
    const m = norm(c);
    if (!m) return;
    const s = n.sizes[i] > 0 ? n.sizes[i] : 1 / n.children.length;
    if (m.kind === "split" && m.dir === n.dir) {
      m.children.forEach((g, k) => {
        kids.push(g);
        sizes.push(s * m.sizes[k]);
      });
    } else {
      kids.push(m);
      sizes.push(s);
    }
  });
  if (kids.length === 0) return null;
  if (kids.length === 1) return kids[0];
  const total = sizes.reduce((a, b) => a + b, 0);
  return { ...n, children: kids, sizes: sizes.map((s) => s / total) };
}

/** Tidy the tree after an edit; if the focused group vanished, focus the one that took its place. */
function tidy(w: Workspace): Workspace {
  const before = leaves(w.root).map((l) => l.id);
  const root = norm(w.root) ?? emptyLeaf(w.focus);
  const ids = leaves(root).map((l) => l.id);
  const focus = ids.includes(w.focus) ? w.focus : ids[Math.min(Math.max(0, before.indexOf(w.focus)), ids.length - 1)];
  return { ...w, root, focus };
}

function insertBeside(root: Node, target: string, leaf: Leaf, edge: Edge): Node {
  const dir = edge === "left" || edge === "right" ? "row" : "col";
  const before = edge === "left" || edge === "top";
  const walk = (n: Node): Node => {
    if (n.kind === "leaf") {
      return n.id !== target
        ? n
        : { kind: "split", id: `${leaf.id}:split`, dir, children: before ? [leaf, n] : [n, leaf], sizes: [0.5, 0.5] };
    }
    const i = n.children.findIndex((c) => c.kind === "leaf" && c.id === target);
    if (i >= 0 && n.dir === dir) {
      const half = n.sizes[i] / 2;
      return {
        ...n,
        children: n.children.flatMap((c, j) => (j === i ? (before ? [leaf, c] : [c, leaf]) : [c])),
        sizes: n.sizes.flatMap((s, j) => (j === i ? [half, half] : [s])),
      };
    }
    return { ...n, children: n.children.map(walk) };
  };
  return walk(root);
}

function splitOff(w: Workspace, a: Extract<Action, { type: "split" }>): Workspace {
  const src = findLeaf(w, a.group);
  const page = a.page ?? src?.active;
  if (!src || !page) return w;
  const moving = a.from ? findLeaf(w, a.from) : undefined;
  // dragging the only tab of a group to its own edge changes nothing
  if (moving && moving.id === src.id && moving.tabs.length === 1) return w;
  // a move out of a one-tab group frees a slot, so only count leaves that would remain
  const frees = moving && moving.tabs.length === 1 ? 1 : 0;
  if (leafCount(w) - frees >= MAX_GROUPS) return w;
  let next = w;
  if (moving) next = update(next, moving.id, (l) => without(l, page));
  const leaf: Leaf = { kind: "leaf", id: a.id, tabs: [page], active: page, pinned: [] };
  return tidy({ ...next, root: insertBeside(next.root, a.group, leaf, a.edge), focus: a.id });
}

export function reduce(w: Workspace, a: Action): Workspace {
  switch (a.type) {
    case "focus":
      return a.group === w.focus || !findLeaf(w, a.group) ? w : { ...w, focus: a.group };

    case "activate":
      return { ...update(w, a.group, (l) => (l.tabs.includes(a.page) ? { ...l, active: a.page } : l)), focus: a.group };

    case "open": {
      const group = a.group && findLeaf(w, a.group) ? a.group : w.focus;
      return { ...update(w, group, (l) => withTab(l, a.page)), focus: group };
    }

    case "openSide": {
      const order = leaves(w.root);
      const i = order.findIndex((l) => l.id === w.focus);
      const next = order[i + 1] ?? (order.length >= MAX_GROUPS ? order[0] : undefined);
      if (next && next.id !== w.focus) return { ...update(w, next.id, (l) => withTab(l, a.page)), focus: next.id };
      if (order.length >= MAX_GROUPS) return reduce(w, { type: "open", page: a.page });
      return splitOff(w, { type: "split", group: w.focus, edge: "right", id: a.id, page: a.page });
    }

    case "cycle":
    case "nth": {
      const l = focusedLeaf(w);
      if (!l.tabs.length) return w;
      const i = l.active ? l.tabs.indexOf(l.active) : -1;
      const to = a.type === "cycle" ? (i + a.delta + l.tabs.length) % l.tabs.length : Math.min(a.n, l.tabs.length - 1);
      return update(w, l.id, (x) => ({ ...x, active: x.tabs[to] }));
    }

    case "close": {
      const l = findLeaf(w, a.group);
      if (!l || !l.tabs.includes(a.page)) return w;
      return tidy({ ...update(w, a.group, (x) => without(x, a.page)), closed: remember(w.closed, [a.page]) });
    }

    case "closeOthers":
    case "closeRight":
    case "closeAll": {
      const l = findLeaf(w, a.group);
      if (!l) return w;
      const at = a.type === "closeAll" ? -1 : l.tabs.indexOf(a.page);
      if (a.type !== "closeAll" && at < 0) return w;
      const gone = l.tabs.filter((t, i) => {
        if (l.pinned.includes(t)) return false; // pinned tabs stay
        if (a.type === "closeAll") return true;
        return a.type === "closeOthers" ? t !== a.page : i > at;
      });
      if (!gone.length) return w;
      return tidy({ ...update(w, a.group, (x) => gone.reduce(without, x)), closed: remember(w.closed, gone) });
    }

    case "pin": {
      return update(w, a.group, (l) => {
        if (!l.tabs.includes(a.page) || l.pinned.includes(a.page) === a.pinned) return l;
        const rest = l.tabs.filter((t) => t !== a.page);
        const pinned = a.pinned ? [...l.pinned, a.page] : l.pinned.filter((t) => t !== a.page);
        rest.splice(a.pinned ? l.pinned.length : pinned.length, 0, a.page);
        return { ...l, tabs: rest, pinned };
      });
    }

    case "split":
      return splitOff(w, a);

    case "move": {
      const from = findLeaf(w, a.from);
      const to = findLeaf(w, a.to);
      if (!from || !to || !from.tabs.includes(a.page)) return w;
      if (from.id === to.id) {
        const tabs = from.tabs.filter((t) => t !== a.page);
        const pinned = from.pinned.includes(a.page);
        let i = a.index ?? from.tabs.length;
        if (from.tabs.indexOf(a.page) < i) i--;
        i = pinned ? Math.min(i, from.pinned.length - 1) : Math.max(i, from.pinned.length);
        tabs.splice(Math.max(0, Math.min(i, tabs.length)), 0, a.page);
        return { ...update(w, from.id, (l) => ({ ...l, tabs, active: a.page })), focus: from.id };
      }
      const out = update(w, from.id, (l) => without(l, a.page));
      return tidy({ ...update(out, to.id, (l) => withTab(l, a.page, a.index)), focus: to.id });
    }

    case "resize":
      return { ...w, root: resizeNode(w.root, a.split, a.sizes) };

    case "single": {
      const all = leaves(w.root);
      const pinned = [...new Set(all.flatMap((l) => l.pinned))];
      const tabs = [...new Set([...pinned, ...all.flatMap((l) => l.tabs)])];
      const leaf = focusedLeaf(w);
      return { ...w, root: { ...leaf, tabs, pinned, active: leaf.active ?? tabs[0] ?? null } };
    }
    case "equalize": {
      const eq = (n: Node): Node => (n.kind === "leaf" ? n : { ...n, sizes: n.children.map(() => 1 / n.children.length), children: n.children.map(eq) });
      return { ...w, root: eq(w.root) };
    }

    case "reopen": {
      const l = focusedLeaf(w);
      const page = w.closed.find((p) => !l.tabs.includes(p));
      if (!page) return w;
      return { ...update(w, l.id, (x) => withTab(x, page)), closed: w.closed.filter((p) => p !== page) };
    }

    case "prune": {
      let changed = false;
      const clean = (n: Node): Node => {
        if (n.kind === "split") return { ...n, children: n.children.map(clean) };
        const gone = n.tabs.filter((t) => !a.exists.has(t));
        if (!gone.length) return n;
        changed = true;
        return gone.reduce(without, n);
      };
      const closed = w.closed.filter((p) => a.exists.has(p));
      const root = clean(w.root);
      if (!changed && closed.length === w.closed.length) return w;
      return tidy({ ...w, root, closed });
    }
  }
}

function resizeNode(n: Node, id: string, sizes: number[]): Node {
  if (n.kind === "leaf") return n;
  if (n.id === id) {
    if (sizes.length !== n.children.length || sizes.some((s) => !(s > 0))) return n;
    const total = sizes.reduce((a, b) => a + b, 0);
    return { ...n, sizes: sizes.map((s) => s / total) };
  }
  return { ...n, children: n.children.map((c) => resizeNode(c, id, sizes)) };
}

// ── saving the layout between visits (page ids only, nothing readable)

export function parseWorkspace(text: string | null): Workspace | null {
  if (!text) return null;
  try {
    const seen = new Set<string>();
    const str = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 100;
    const read = (v: any, depth: number): Node | null => {
      if (!v || typeof v !== "object" || depth > MAX_DEPTH || !str(v.id) || seen.has(v.id)) return null;
      seen.add(v.id);
      if (v.kind === "leaf") {
        if (!Array.isArray(v.tabs) || !v.tabs.every(str)) return null;
        const unique = [...new Set<string>(v.tabs)];
        const pinned = unique.filter((t) => Array.isArray(v.pinned) && v.pinned.includes(t));
        const tabs = [...pinned, ...unique.filter((t) => !pinned.includes(t))];
        return { kind: "leaf", id: v.id, tabs, pinned, active: tabs.includes(v.active) ? v.active : (tabs[0] ?? null) };
      }
      if (v.kind === "split" && (v.dir === "row" || v.dir === "col") && Array.isArray(v.children) && v.children.length >= 2) {
        const children = v.children.map((c: unknown) => read(c, depth + 1));
        if (children.some((c: Node | null) => !c)) return null;
        const ok = Array.isArray(v.sizes) && v.sizes.length === children.length && v.sizes.every((s: unknown) => typeof s === "number" && s > 0);
        const sizes: number[] = ok ? (v.sizes as number[]) : children.map(() => 1);
        const total = sizes.reduce((a: number, b: number) => a + b, 0);
        return { kind: "split", id: v.id, dir: v.dir, children, sizes: sizes.map((s) => s / total) };
      }
      return null;
    };
    const raw = JSON.parse(text);
    const root = read(raw?.root, 0);
    if (!root || leaves(root).length > MAX_GROUPS) return null;
    const ids = leaves(root).map((l) => l.id);
    const closed = Array.isArray(raw.closed) ? raw.closed.filter(str).slice(0, MAX_CLOSED) : [];
    return { root, focus: ids.includes(raw.focus) ? raw.focus : ids[0], closed };
  } catch {
    return null;
  }
}
