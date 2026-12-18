import type { CSSProperties, ReactNode } from "react";
import { Noise, steps, tween, typed } from "./fx";
import {
  BOOKS,
  Btn,
  C,
  Crumb,
  DITHER,
  Kbd,
  MONO,
  SaveState,
  Sidebar,
  TopBar,
  TypeSwitch,
} from "./ui";

export const W = 1440;
export const H = 900;

export function Shell({ active, children }: { active: "shelf" | "postgres" | "sync"; children: ReactNode }) {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", background: C.paper }}>
      <Sidebar active={active} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", position: "relative" }}>{children}</div>
    </div>
  );
}

const card: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  background: C.white,
  border: `1px solid ${C.ink}`,
  boxShadow: `3px 3px 0 ${C.ink}`,
};

/* ── 1. Shelf ────────────────────────────────────────────────────── */

const CONTINUE = [
  ["Research log · text", "Postgres index notes", "The pages list query was doing a sequential scan…", "edited 2 min ago"],
  ["Research log · canvas", "Sync architecture", "Browser, crypto worker, Axum API, Postgres, R2.", "edited 1 hour ago"],
  ["Rust learnings · text", "Lifetimes, finally", "A reference can't outlive the value it points to.", "edited yesterday"],
];

export function Shelf({ f, pressed = -1 }: { f: number; pressed?: number }) {
  return (
    <Shell active="shelf">
      <TopBar
        right={
          <>
            <Btn>New notebook</Btn>
            <Btn primary>
              New page <Kbd>C</Kbd>
            </Btn>
          </>
        }
      >
        <span style={{ fontWeight: 600 }}>Shelf</span>
      </TopBar>
      <main style={{ padding: "36px 40px", display: "flex", flexDirection: "column", gap: 36 }}>
        <div>
          <div style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-.02em" }}>Good evening</div>
          <div style={{ fontFamily: MONO, fontSize: 13, color: C.muted, marginTop: 8 }}>
            6 notebooks · 214 pages · encrypted on this device
          </div>
        </div>
        <section>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 14 }}>Continue where you left off</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20 }}>
            {CONTINUE.map(([meta, title, body, when]) => (
              <div key={title} style={{ ...card, padding: "16px 18px", gap: 8 }}>
                <span style={{ fontFamily: MONO, fontSize: 12, color: C.muted }}>{meta}</span>
                <span style={{ fontSize: 16, fontWeight: 600 }}>{title}</span>
                <span style={{ fontSize: 14, lineHeight: 1.5, color: C.muted }}>{body}</span>
                <span style={{ fontFamily: MONO, fontSize: 12, color: C.muted }}>{when}</span>
              </div>
            ))}
          </div>
        </section>
        <section>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 14 }}>Notebooks</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 18 }}>
            {BOOKS.map((b, i) => {
              const down = i === 0 && f >= pressed && pressed >= 0;
              return (
                <div
                  key={b.name}
                  style={{
                    ...card,
                    translate: down ? "2px 2px" : "0 0",
                    boxShadow: down ? `1px 1px 0 ${C.ink}` : card.boxShadow,
                  }}
                >
                  <div
                    style={{
                      height: 150,
                      borderBottom: `1px solid ${C.ink}`,
                      padding: 14,
                      display: "flex",
                      alignItems: "flex-end",
                      backgroundColor: C.paper,
                      ...DITHER[b.tex],
                    }}
                  >
                    <div style={{ background: C.white, border: `1px solid ${C.ink}`, padding: "7px 9px", fontWeight: 600, fontSize: 14 }}>
                      {b.name}
                    </div>
                  </div>
                  <div style={{ fontFamily: MONO, display: "flex", justifyContent: "space-between", padding: "9px 11px", fontSize: 12, color: C.muted }}>
                    <span>{b.count} pages</span>
                    <span>{b.when}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </Shell>
  );
}

/* ── 2. Text page ────────────────────────────────────────────────── */

const PARA =
  "The pages list query was doing a sequential scan. Plan: a composite index on (notebook_id, updated_at), then compare p95 with the same k6 run.";

export const EDITOR_SAVE = { start: 300, covered: 314, reveal: 328, done: 346 };
/** Frame (editor-local) at which the picked canvas is inserted. */
export const INSERT = 200;
/** Where the embedded canvas sits, in frame coordinates (for the cursor). */
export const EMBED = { x: 502, y: 340, w: 700, h: 236 };
export const EMBED_DRAG = { start: 262, end: 284 };

function MiniNode({ f, at, x, y, title, dark }: { f: number; at: number; x: number; y: number; title: string; dark?: boolean }) {
  const p = steps(tween(f, [at, at + 6], [0, 1]), 3);
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: 150,
        height: 48,
        boxSizing: "border-box",
        padding: "0 14px",
        display: "flex",
        alignItems: "center",
        fontSize: 14,
        fontWeight: 600,
        border: `1px solid ${C.ink}`,
        background: dark ? C.ink : C.white,
        color: dark ? C.paper : C.ink,
        boxShadow: `2px 2px 0 ${C.ink}`,
        opacity: p > 0 ? 1 : 0,
        scale: 0.85 + 0.15 * p,
      }}
    >
      {title}
    </div>
  );
}

function EmbeddedCanvas({ f }: { f: number }) {
  // f is local to the moment the block is inserted.
  const grow = steps(tween(f, [0, 8], [0, 1]), 4);
  const drag = tween(f, [EMBED_DRAG.start - INSERT, EMBED_DRAG.end - INSERT], [0, 1]);
  const line = tween(f, [30, 46], [0, 1]);
  const edge = (at: number) => 1 - tween(f, [at, at + 10], [0, 1]);
  const px = 400 + drag * 36;
  const py = 132 + drag * 10;
  return (
    <div
      style={{
        position: "relative",
        height: (EMBED.h) * grow,
        overflow: "hidden",
        border: `1px solid ${C.ink}`,
        background: C.white,
        boxShadow: `3px 3px 0 ${C.ink}`,
        opacity: grow > 0 ? 1 : 0,
      }}
    >
      <div
        style={{
          height: 34,
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 12px",
          borderBottom: `1px solid ${C.ink}`,
          fontSize: 13,
          background: C.paper,
        }}
      >
        <svg width={12} height={12} viewBox="0 0 8 8" shapeRendering="crispEdges">
          <path d="M0 0h8v8H0zM1 1v6h6V1zM2 4h1v1H2zM4 2h1v1H4zM5 5h1v1H5z" fill={C.ink} fillRule="evenodd" />
        </svg>
        <span style={{ fontWeight: 600 }}>Sync architecture</span>
        <span style={{ fontFamily: MONO, fontSize: 11, color: C.muted }}>canvas</span>
        <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 11, color: C.muted }}>Open full canvas ↗</span>
      </div>
      <div
        style={{
          position: "absolute",
          inset: "34px 0 0 0",
          backgroundImage: "radial-gradient(#B4B0A7 1px,transparent 1.4px)",
          backgroundSize: "14px 14px",
        }}
      >
        <div style={{ position: "absolute", left: 340, top: 10, height: 180 * line, borderLeft: `2px dashed ${C.ink}` }} />
        <svg width={700} height={200} style={{ position: "absolute", inset: 0 }} shapeRendering="crispEdges">
          <g stroke={C.ink} strokeWidth={2} fill="none">
            <path d="M190 54H396" pathLength={1} strokeDasharray="1" strokeDashoffset={edge(34)} />
            <path d="M115 78V128" pathLength={1} strokeDasharray="1" strokeDashoffset={edge(40)} />
            <path d={`M475 78V${py}`} strokeDasharray="1" pathLength={1} strokeDashoffset={edge(46)} />
          </g>
        </svg>
        <MiniNode f={f} at={10} x={40} y={30} title="Browser" />
        <MiniNode f={f} at={16} x={40} y={132} title="Crypto worker" dark />
        <MiniNode f={f} at={22} x={400} y={30} title="Axum API" />
        <MiniNode f={f} at={28} x={px} y={py} title="Postgres" />
      </div>
    </div>
  );
}

const SLASH = [
  ["Heading", "#"],
  ["Checklist", "[ ]"],
  ["Embed canvas", "▦"],
  ["Embed image", "▣"],
  ["New canvas", "+"],
];

const CANVASES: [string, string, string][] = [
  ["Sync architecture", "Research log", "check"],
  ["System overview", "System design", "big"],
  ["Deploy flow", "System design", "diag"],
  ["Kitchen layout", "Recipes", "fine"],
];

function CanvasPicker({ f }: { f: number }) {
  // f is editor-local
  const q = typed("sync", f, 166, 10);
  const done = "Sync architecture";
  const list = q ? CANVASES.filter(([t]) => t.toLowerCase().includes(q)) : CANVASES;
  const ghost = q.length >= 2 && done.toLowerCase().startsWith(q) ? done.slice(q.length) : "";
  const enter = f >= 192;
  return (
    <div
      style={{
        position: "absolute",
        top: 34,
        left: 0,
        width: 420,
        border: `1px solid ${C.ink}`,
        background: C.white,
        boxShadow: `4px 4px 0 ${C.ink}`,
        zIndex: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 14px", borderBottom: `1px solid ${C.hair}`, fontSize: 15 }}>
        <span style={{ color: C.muted, fontFamily: MONO, fontSize: 12 }}>Embed canvas</span>
        <span style={{ color: C.faint }}>›</span>
        <span>
          {q || <span style={{ color: C.faint }}>Search canvases</span>}
          <span style={{ display: "inline-block", width: 7, height: 17, background: C.ink, verticalAlign: "-3px" }} />
          <span style={{ color: C.faint }}>{ghost}</span>
        </span>
        {ghost && <Kbd style={{ marginLeft: "auto", color: C.muted }}>Tab</Kbd>}
      </div>
      <div style={{ padding: 4 }}>
        {list.map(([t, nb, tex], i) => {
          const on = i === 0;
          return (
            <div
              key={t}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "8px 10px",
                fontSize: 14,
                background: on ? (enter ? C.ink : C.sel) : "transparent",
                color: on && enter ? C.paper : C.ink,
                boxShadow: on ? `inset 3px 0 0 ${C.ink}` : "none",
              }}
            >
              <span style={{ width: 34, height: 24, border: `1px solid ${on && enter ? C.paper : C.ink}`, background: C.paper, ...DITHER[tex] }} />
              <span style={{ flex: 1 }}>{t}</span>
              <span style={{ fontFamily: MONO, fontSize: 11, color: on && enter ? C.paper : C.muted }}>{nb}</span>
            </div>
          );
        })}
        <div style={{ padding: "8px 10px", fontSize: 13.5, color: C.muted, borderTop: `1px dashed ${C.hair}`, marginTop: 4 }}>+ New canvas</div>
      </div>
    </div>
  );
}

export function Editor({ f }: { f: number }) {
  const S = EDITOR_SAVE;
  const title = typed("Postgres index notes", f, 6, 26);
  const para = typed(PARA, f, 44, 56);
  const slashText = typed("/embed", f, 134, 14);
  const typingTitle = f >= 6 && title.length < 20;
  const typingPara = f >= 44 && para.length < PARA.length;
  const inserted = f >= INSERT;
  const menuOpen = f >= 134 && f < 158;
  const pickerOpen = f >= 158 && !inserted;
  const filtered = slashText.length > 2 ? SLASH.filter(([n]) => n.toLowerCase().startsWith(slashText.slice(1))) : SLASH;
  const enter = f >= 152;
  const noise =
    f < S.covered ? tween(f, [S.start, S.covered], [0, 1]) : tween(f, [S.reveal, S.done], [1, 0]);
  const status = f < 6 ? "Saved" : f < S.start ? "Editing" : f < S.done ? "Encrypting…" : "Saved";
  const cursor = <span style={{ display: "inline-block", width: 8, height: "0.95em", background: C.ink, verticalAlign: "-0.12em", marginLeft: 2 }} />;

  return (
    <Shell active="postgres">
      <TopBar right={<><SaveState label={status} /><TypeSwitch canvas={false} /></>}>
        <Crumb book="Research log" page={title || "Untitled"} />
      </TopBar>
      <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "44px 40px" }}>
        <div style={{ position: "relative", width: 700, height: 600 }}>
          <article style={{ width: 700 }}>
            <div style={{ fontFamily: MONO, fontSize: 12, color: C.muted, marginBottom: 12 }}>Research log · text page</div>
            <div style={{ fontSize: 36, lineHeight: 1.15, fontWeight: 700, letterSpacing: "-.02em", minHeight: 42 }}>
              {title || <span style={{ color: C.faint }}>Untitled</span>}
              {typingTitle && cursor}
            </div>
            <div style={{ display: "flex", gap: 8, margin: "16px 0 26px", opacity: f >= 36 ? 1 : 0 }}>
              {["#postgres", "#perf"].map((t) => (
                <span key={t} style={{ font: `500 12px ${MONO}`, border: `1px solid ${C.ink}`, padding: "3px 8px", background: C.white }}>
                  {t}
                </span>
              ))}
            </div>
            <div style={{ fontSize: 16.5, lineHeight: 1.7, color: "#1C1B19" }}>
              <p style={{ margin: "0 0 18px", minHeight: 56 }}>
                {para}
                {typingPara && cursor}
              </p>
              <div style={{ position: "relative", minHeight: 30 }}>
                {f >= 134 && f < 158 && (
                  <p style={{ margin: 0, color: C.muted }}>
                    {slashText}
                    {cursor}
                  </p>
                )}
                {pickerOpen && <p style={{ margin: 0, color: C.faint }}>Embedding a canvas…</p>}
                {pickerOpen && <CanvasPicker f={f} />}
                {menuOpen && (
                  <div
                    style={{
                      position: "absolute",
                      top: 34,
                      left: 0,
                      width: 240,
                      border: `1px solid ${C.ink}`,
                      background: C.white,
                      boxShadow: `3px 3px 0 ${C.ink}`,
                      padding: 4,
                      zIndex: 5,
                    }}
                  >
                    {filtered.map(([n, icon], i) => {
                      const on = i === 0;
                      return (
                        <div
                          key={n}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            padding: "7px 10px",
                            fontSize: 14,
                            background: on ? (enter ? C.ink : C.sel) : "transparent",
                            color: on && enter ? C.paper : C.ink,
                          }}
                        >
                          <span style={{ fontFamily: MONO, fontSize: 12, width: 20 }}>{icon}</span>
                          {n}
                        </div>
                      );
                    })}
                  </div>
                )}
                {inserted && <EmbeddedCanvas f={f - INSERT} />}
              </div>
            </div>
          </article>
          <Noise progress={noise} width={720} height={600} cell={8} seed={3} />
        </div>
      </main>
    </Shell>
  );
}

/* ── 3. ⌘K palette ───────────────────────────────────────────────── */

export function Palette({ f }: { f: number }) {
  const q = typed("sync", f, 12, 10);
  const open = steps(tween(f, [0, 6], [0, 1]), 3);
  const all = [
    ["Postgres index notes", "Research log"],
    ["Lifetimes, finally", "Rust learnings"],
    ["Sync architecture", "Research log"],
    ["Notes on sync conflicts", "Reading notes"],
  ];
  const results = q.length >= 2 ? all.filter(([t]) => t.toLowerCase().includes(q)) : all;
  const enter = f >= 54;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <Editor f={359} />
      <div style={{ position: "absolute", inset: 0, opacity: 0.12 * open, ...DITHER.check }} />
      <div
        style={{
          position: "absolute",
          left: 264 + (W - 264 - 640) / 2,
          top: 150,
          width: 640,
          opacity: open,
          translate: `0 ${(1 - open) * 8}px`,
          border: `1px solid ${C.ink}`,
          background: C.white,
          boxShadow: `5px 5px 0 ${C.ink}`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 18px", borderBottom: `1px solid ${C.hair}`, fontSize: 18 }}>
          <span style={{ color: C.muted }}>›</span>
          <span>{q || <span style={{ color: C.faint }}>Search notes and commands</span>}</span>
          <span style={{ display: "inline-block", width: 9, height: 20, background: C.ink, marginLeft: -6, opacity: Math.floor(f / 8) % 2 ? 0 : 1 }} />
        </div>
        <div style={{ padding: 6 }}>
          {results.map(([t, nb], i) => {
            const on = i === 0;
            return (
              <div
                key={t}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "11px 12px",
                  fontSize: 15,
                  background: on ? (enter ? C.ink : C.sel) : "transparent",
                  color: on && enter ? C.paper : C.ink,
                  boxShadow: on ? `inset 3px 0 0 ${C.ink}` : "none",
                }}
              >
                <span>{t}</span>
                <span style={{ fontFamily: MONO, fontSize: 12, color: on && enter ? C.paper : C.muted }}>{nb}</span>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", borderTop: `1px solid ${C.hair}`, padding: "9px 18px", fontFamily: MONO, fontSize: 12, color: C.muted }}>
          <span>searched on this device</span>
          <span>
            <Kbd>↵</Kbd> open
          </span>
        </div>
      </div>
    </div>
  );
}

/* ── 4. Canvas page ──────────────────────────────────────────────── */

function Node({
  f,
  at,
  x,
  y,
  w = 200,
  title,
  sub,
  dark,
  dashed,
}: {
  f: number;
  at: number;
  x: number;
  y: number;
  w?: number;
  title: string;
  sub: string;
  dark?: boolean;
  dashed?: boolean;
}) {
  const p = steps(tween(f, [at, at + 8], [0, 1]), 4);
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: w,
        height: 90,
        boxSizing: "border-box",
        padding: "14px 16px",
        border: `1px ${dashed ? "dashed" : "solid"} ${C.ink}`,
        background: dark ? C.ink : C.white,
        color: dark ? C.paper : C.ink,
        boxShadow: dashed ? "none" : `3px 3px 0 ${C.ink}`,
        opacity: p > 0 ? 1 : 0,
        scale: 0.85 + 0.15 * p,
      }}
    >
      <div style={{ fontWeight: 600, fontSize: 16 }}>{title}</div>
      <div style={{ fontFamily: MONO, fontSize: 12, marginTop: 6, color: dark ? "#CFCCC4" : C.muted }}>{sub}</div>
    </div>
  );
}

export function CanvasPage({ f }: { f: number }) {
  const line = tween(f, [40, 60], [0, 1]);
  const edge = (at: number) => 1 - tween(f, [at, at + 12], [0, 1]);
  const stickyIn = steps(tween(f, [92, 98], [0, 1]), 3);
  const note = typed("Keys never cross the dashed line.", f, 102, 30);
  const sx = 300;
  const sy = 520;
  return (
    <Shell active="sync">
      <TopBar right={<><SaveState label="Saved" /><TypeSwitch canvas /></>}>
        <Crumb book="Research log" page="Sync architecture" />
      </TopBar>
      <main
        style={{
          flex: 1,
          position: "relative",
          overflow: "hidden",
          backgroundImage: "radial-gradient(#B4B0A7 1px,transparent 1.4px)",
          backgroundSize: "16px 16px",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: "50%",
            translate: "-50% 0",
            top: 16,
            display: "flex",
            gap: 2,
            padding: 3,
            border: `1px solid ${C.ink}`,
            background: C.white,
            boxShadow: `3px 3px 0 ${C.ink}`,
            fontFamily: MONO,
            fontSize: 12,
          }}
        >
          {["V", "H", "R", "A", "P", "T", "S", "I"].map((k, i) => (
            <span
              key={k}
              style={{
                width: 34,
                height: 30,
                display: "grid",
                placeItems: "center",
                background: (f < 72 ? i === 0 : i === 6) ? C.ink : "transparent",
                color: (f < 72 ? i === 0 : i === 6) ? C.paper : C.ink,
              }}
            >
              {k}
            </span>
          ))}
        </div>

        <span style={{ position: "absolute", left: 330, top: 92, fontSize: 12, fontWeight: 600, color: C.muted, opacity: line }}>
          Client · readable
        </span>
        <span style={{ position: "absolute", left: 590, top: 92, fontSize: 12, fontWeight: 600, opacity: line }}>
          Server · ciphertext only
        </span>
        <div style={{ position: "absolute", left: 570, top: 84, height: 640 * line, borderLeft: `2px dashed ${C.ink}` }} />

        <svg width={1176} height={848} style={{ position: "absolute", inset: 0 }} shapeRendering="crispEdges">
          <g stroke={C.ink} strokeWidth={2} fill="none">
            <path d="M320 215H654" pathLength={1} strokeDasharray="1" strokeDashoffset={edge(44)} />
            <path d="M220 260V336" pathLength={1} strokeDasharray="1" strokeDashoffset={edge(50)} />
            <path d="M770 260V336" pathLength={1} strokeDasharray="1" strokeDashoffset={edge(56)} />
            <path d="M870 215H1030V336" pathLength={1} strokeDasharray="1" strokeDashoffset={edge(62)} />
          </g>
        </svg>
        <span style={{ position: "absolute", left: 390, top: 204, fontFamily: MONO, fontSize: 11.5, background: C.paper, padding: "0 6px", opacity: f >= 56 ? 1 : 0 }}>
          HTTPS · ciphertext
        </span>

        <Node f={f} at={4} x={120} y={170} title="Browser" sub="React SPA" />
        <Node f={f} at={12} x={120} y={350} title="Crypto worker" sub="libsodium · keys in memory" dark />
        <Node f={f} at={20} x={670} y={170} title="Axum API" sub="auth · records · sync" />
        <Node f={f} at={28} x={670} y={350} title="Postgres" sub="encrypted records" />
        <Node f={f} at={36} x={940} y={350} w={180} title="R2 blobs" sub="photos, attachments" dashed />

        <div
          style={{
            position: "absolute",
            left: sx,
            top: sy,
            width: 250,
            border: `1px solid ${C.ink}`,
            background: C.white,
            boxShadow: `3px 3px 0 ${C.ink}`,
            rotate: "-1.5deg",
            opacity: stickyIn > 0 ? 1 : 0,
            scale: 0.9 + 0.1 * stickyIn,
          }}
        >
          <div style={{ height: 10, borderBottom: `1px solid ${C.ink}`, ...DITHER.check }} />
          <div style={{ padding: "12px 14px", fontSize: 15, lineHeight: 1.5, fontWeight: 500, minHeight: 45 }}>
            {note}
            {f >= 98 && f < 140 && (
              <span style={{ display: "inline-block", width: 7, height: 16, background: C.ink, verticalAlign: "-2px", marginLeft: 1 }} />
            )}
          </div>
        </div>

        <div style={{ position: "absolute", left: 20, bottom: 20, display: "flex", alignItems: "center", border: `1px solid ${C.ink}`, background: C.white, fontFamily: MONO, fontSize: 12 }}>
          <span style={{ width: 34, height: 34, display: "grid", placeItems: "center", borderRight: `1px solid ${C.ink}` }}>−</span>
          <span style={{ padding: "0 12px" }}>100%</span>
          <span style={{ width: 34, height: 34, display: "grid", placeItems: "center", borderLeft: `1px solid ${C.ink}` }}>+</span>
        </div>
      </main>
    </Shell>
  );
}
