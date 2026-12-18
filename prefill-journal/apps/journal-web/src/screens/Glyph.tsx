// Center one-pixel strokes on the pixel grid, independent of the button size.
export function Glyph({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden width="15" height="15" viewBox="-0.5 -0.5 15 15" fill="none" stroke="currentColor" strokeLinecap="square" shapeRendering="crispEdges">
      <path d={paths[name]} />
    </svg>
  );
}

const paths = {
  insert: "M7 1V13M1 7H13",
  text: "M1 4V1H13V4M7 1V13M4 13H10",
  undo: "M5 1L1 5L5 9M1 5H10L13 8V10L10 13H6",
  redo: "M9 1L13 5L9 9M13 5H4L1 8V10L4 13H8",
  pen: "M1 13L2 9L10 1H11L13 3V4L5 12ZM8 3L11 6M2 9L5 12",
  eraser: "M5 13L1 9V8L8 1H9L13 5V6L6 13ZM4 5L9 10M5 13H13",
};
