import { Icon, type IconName } from "../icons";
import { isCanvas, isPdfPage, searchText } from "../notes/page";
import { parse, toSvg } from "../notes/draw";
import type { Entry, Page, Picture } from "../notes/types";

/** Small pixel-art page icons: 8×8 bitmaps drawn in the current colour. */
export const PIXEL_ICONS: Record<string, string> = {
  star: "..##....|..##....|########|.######.|..####..|.##..##.|.#....#.|........",
  heart: ".##..##.|########|########|########|.######.|..####..|...##...|........",
  bolt: "....###.|...###..|..###...|.######.|...###..|..###...|.###....|.#......",
  bulb: "...###..|..#####.|.##.##..|.##.##..|..#####.|...###..|..#####.|........",
  flag: ".##.....|.#####..|.#######|.#####..|.##.....|.##.....|.##.....|........",
  leaf: "......##|....####|..#####.|.####.#.|.####...|.###.#..|.##.....|#.......",
  book: ".#######|.#.....#|.#####.#|.#.....#|.#####.#|.#.....#|.#######|........",
  coffee: ".##.##..|.######.|.######.|.######.|..####..|........|.#......|.#####..",
  rocket: ".....##.|....####|...####.|..###.#.|.##..#..|.#..#...|#..#....|.#......",
  smile: ".##..##.|.##..##.|........|#......#|#......#|.#....#.|..####..|........",
  sun: "...#....|.#.#.#..|..###...|#######.|..###...|.#.#.#..|...#....|........",
  moon: "...####.|..###...|.###....|.###....|.###....|..###...|...####.|........",
  pin: "..####..|.######.|.##..##.|.##..##.|.######.|..####..|....##..|....##..",
  gift: "..#..#..|########|.######.|.#.##.#.|.######.|.#.##.#.|.#.##.#.|........",
  music: "....####|....#..#|....#..#|....#..#|..###.##|.#####.#|.#######|..###...",
  check: "......##|.....##.|....##..|#..##...|##.#....|###.....|.#......|........",
  home: "...##...|..####..|.######.|##.##.##|...##...|...##...|..####..|........",
  plane: "....##..|....##..|..####..|########|..####..|...#.#..|..#..#..|.##..##.",
};

export const PIXEL_ICON_NAMES = Object.keys(PIXEL_ICONS);

export const FOLDER_COLORS: { id: string; label: string }[] = [
  { id: "#E6BE58", label: "Yellow" },
  { id: "#E89570", label: "Coral" },
  { id: "#69BE89", label: "Green" },
  { id: "#72A8E8", label: "Blue" },
  { id: "#A48BEA", label: "Violet" },
  { id: "#4DC5B1", label: "Teal" },
  { id: "#b8b3a7", label: "Stone" },
];

function bitmapPath(bits: string): string {
  const rows = bits.split("|");
  let d = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === "#") d += `M${x} ${y}h1v1h-1z`;
  });
  return d;
}

const PATHS = Object.fromEntries(Object.entries(PIXEL_ICONS).map(([k, v]) => [k, bitmapPath(v)]));

/** A pixel-art icon from the built-in set, or null when the name is unknown. */
export function PixelIcon({ name, size = 14, className = "", color }: { name: string; size?: number; className?: string; color?: string }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden className={`pixel-ico ${className}`} style={color ? { color } : undefined}>
      <path d={d} fill="currentColor" />
    </svg>
  );
}

/** The icon for a page: its chosen pixel icon, or the default glyph for its kind. */
export function PageGlyph({ page, size = 14, className = "" }: { page: Page; size?: number; className?: string }) {
  if (page.icon && PATHS[page.icon]) return <PixelIcon name={page.icon} size={size} className={className} />;
  const name: IconName = isCanvas(page) ? "canvas" : "file";
  return <Icon name={name} className={`shrink-0 ${className}`} />;
}

/** A short one-line excerpt of a page for lists and cards. */
export function excerptOf(page: Page, max = 90): string {
  let text = searchText(page)
    .replace(/::(?:sticker|drawing|file|pageLink)\[[^\]]*\]/g, " ")
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/[#*_`>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text && isCanvas(page)) text = "Empty drawing";
  if (!text && isPdfPage(page)) text = "PDF with no highlights yet";
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

/** A small SVG preview of a drawing page (or nothing for other kinds). */
export function DrawingThumb({ page, images }: { page: Page; images: Map<string, Entry<Picture>> }) {
  if (!isCanvas(page)) return null;
  try {
    const doc = parse(page.body);
    if (!doc.els.length) return null;
    return <span aria-hidden className="block w-full" dangerouslySetInnerHTML={{ __html: toSvg(doc, 16, (b) => images.get(b)?.data.data) }} />;
  } catch {
    return null;
  }
}

/** "Today, 14:02" / "Yesterday" / "12 Dec 2026" for cards. */
export function whenLabel(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (same) return `Today, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

/** Pick an icon for a page, or clear it. */
export function IconPicker({ current, onPick, onClose, title = "Page icon" }: { current?: string; onPick: (icon?: string) => void; onClose: () => void; title?: string }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/30 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="notch w-full max-w-[320px] border border-ink bg-paper p-3 shadow-[3px_3px_0_var(--color-ink)]">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="size-8 text-muted hover:text-ink">
            ×
          </button>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          <button
            type="button"
            aria-label="No icon"
            aria-pressed={!current}
            title="Default"
            onClick={() => onPick(undefined)}
            className={`grid h-11 place-items-center border text-[11px] ${!current ? "border-ink bg-ink text-paper" : "border-hair hover:border-ink"}`}
          >
            none
          </button>
          {PIXEL_ICON_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={current === name}
              title={name}
              onClick={() => onPick(name)}
              className={`grid h-11 place-items-center border ${current === name ? "border-ink bg-ink text-paper" : "border-hair hover:border-ink"}`}
            >
              <PixelIcon name={name} size={20} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Pick a colour for a folder, or clear it. */
export function ColorPicker({ current, onPick, onClose, title = "Folder colour" }: { current?: string; onPick: (color?: string) => void; onClose: () => void; title?: string }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/30 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="notch w-full max-w-[300px] border border-ink bg-paper p-3 shadow-[3px_3px_0_var(--color-ink)]">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="size-8 text-muted hover:text-ink">
            ×
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-label="No colour"
            aria-pressed={!current}
            onClick={() => onPick(undefined)}
            className={`h-9 border px-3 font-mono text-[12px] ${!current ? "border-ink bg-ink text-paper" : "border-hair hover:border-ink"}`}
          >
            none
          </button>
          {FOLDER_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-label={c.label}
              title={c.label}
              aria-pressed={current === c.id}
              onClick={() => onPick(c.id)}
              className={`grid size-9 place-items-center border ${current === c.id ? "border-ink outline-2 -outline-offset-4 outline-ink" : "border-ink/30 hover:border-ink"}`}
              style={{ background: c.id }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
