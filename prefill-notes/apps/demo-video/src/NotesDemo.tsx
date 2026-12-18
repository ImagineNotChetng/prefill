import { useEffect, useState } from "react";
import { AbsoluteFill, Sequence, continueRender, delayRender, useCurrentFrame } from "remotion";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { Cursor, Noise, steps, tween } from "./fx";
import { CanvasPage, EMBED, EMBED_DRAG, Editor, H, Palette, Shelf, W } from "./scenes";
import { C, MONO, SANS } from "./ui";

export const FPS = 30;
const T = { shelf: 0, editor: 120, palette: 480, canvas: 570, server: 720, end: 840 };
export const DURATION = T.end;

function Local({ from, to, children }: { from: number; to: number; children: (f: number) => React.ReactNode }) {
  const frame = useCurrentFrame();
  return (
    <Sequence from={from} durationInFrames={to - from}>
      {children(frame - from)}
    </Sequence>
  );
}

function Camera({ scale, ox, oy, children }: { scale: number; ox: number; oy: number; children: React.ReactNode }) {
  return (
    <AbsoluteFill style={{ scale: String(scale), transformOrigin: `${ox}px ${oy}px` }}>{children}</AbsoluteFill>
  );
}

const START: [number, number, number] = [0, 1150, 780];

function ServerView({ f }: { f: number }) {
  const cover = f < 60 ? tween(f, [0, 22], [0, 1]) : tween(f, [72, 100], [1, 0]);
  const plate = steps(tween(f, [24, 30], [0, 1]) * (1 - tween(f, [62, 68], [0, 1])), 3);
  return (
    <AbsoluteFill>
      {f < 60 ? <CanvasPage f={150} /> : <Shelf f={0} />}
      <Noise progress={cover} width={W} height={H} cell={10} seed={9} />
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          translate: "-50% -50%",
          opacity: plate,
          background: C.paper,
          border: `1px solid ${C.ink}`,
          boxShadow: `5px 5px 0 ${C.ink}`,
          padding: "22px 30px",
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: 30, fontWeight: 600, letterSpacing: "-.02em" }}>What our server sees</div>
        <div style={{ fontFamily: MONO, fontSize: 14, color: C.muted, marginTop: 8 }}>
          the same notebook, without your key
        </div>
      </div>
      {f >= 80 && <Cursor path={[START]} />}
    </AbsoluteFill>
  );
}

export function NotesDemo() {
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    document.fonts.ready.then(() => continueRender(handle));
  }, [handle]);

  return (
    <AbsoluteFill style={{ background: C.paper, color: C.ink, fontFamily: SANS, overflow: "hidden" }}>
      <Local from={T.shelf} to={T.editor}>
        {(f) => (
          <AbsoluteFill>
            <Shelf f={f} pressed={92} />
            <Cursor path={[START, [20, 1150, 780], [80, 392, 470]]} clicks={[92]} />
          </AbsoluteFill>
        )}
      </Local>

      <Local from={T.editor} to={T.palette}>
        {(f) => {
          const z = tween(f, [0, 30], [0, 1]) * (1 - tween(f, [342, 360], [0, 1]));
          return (
            <Camera scale={1 + 0.2 * z} ox={1380} oy={0}>
              <Editor f={f} />
              {f >= 244 && f < 296 && (
                <Cursor
                  path={[
                    [244, 1000, 760],
                    [258, EMBED.x + 470, EMBED.y + 34 + 128],
                    [EMBED_DRAG.start, EMBED.x + 470, EMBED.y + 34 + 128],
                    [EMBED_DRAG.end, EMBED.x + 506, EMBED.y + 34 + 138],
                    [296, EMBED.x + 600, EMBED.y + 260],
                  ]}
                  clicks={[EMBED_DRAG.start]}
                />
              )}
            </Camera>
          );
        }}
      </Local>

      <Local from={T.palette} to={T.canvas}>
        {(f) => <Palette f={f} />}
      </Local>

      <Local from={T.canvas} to={T.server}>
        {(f) => (
          <AbsoluteFill>
            <CanvasPage f={f} />
            {f >= 56 && (
              <Cursor
                path={[[56, 1000, 760], [70, 942, 86], [74, 942, 86], [90, 580, 590], [94, 580, 590], [120, 760, 700]]}
                clicks={[72, 92]}
              />
            )}
          </AbsoluteFill>
        )}
      </Local>

      <Local from={T.server} to={T.end}>
        {(f) => <ServerView f={f} />}
      </Local>
    </AbsoluteFill>
  );
}
