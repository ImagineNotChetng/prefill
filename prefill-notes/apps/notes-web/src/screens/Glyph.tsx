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
  bold: "M3 1H9L11 3V5L9 7H3ZM3 7H10L12 9V11L10 13H3ZM4 1V13",
  italic: "M6 1H13M1 13H8M10 1L4 13",
  strike: "M11 3L9 1H5L3 3V5L5 7H9L11 9V11L9 13H5L3 11M0 7H14",
  code: "M3 4L0 7L3 10M11 4L14 7L11 10M9 1L5 13",
  link: "M6 4L9 1H11L13 3V5L10 8M4 6L1 9V11L3 13H5L8 10M5 9L9 5",
  page: "M6 2H1V13H12V8M6 8L13 1M8 1H13V6",
  checklist: "M7 2H1V13H12V7M4 6L7 9L14 2",
  select: "M2 1V13L6 9H13ZM7 9L10 14",
  hand: "M4 8V3H6V1H8V2H10V4H12V10L10 13H5L1 9V7H2L4 9M6 3V6M8 2V6M10 4V7",
  rect: "M1 2H13V12H1Z",
  diamond: "M7 0L14 7L7 14L0 7Z",
  ellipse: "M5 1H9L13 5V9L9 13H5L1 9V5Z",
  arrow: "M1 13L13 1M5 1H13V9",
  line: "M1 13L13 1",
  sticky: "M1 1H13V9L9 13H1ZM9 13V9H13",
  image: "M1 1H13V13H1ZM1 11L5 7L7 9L11 5L13 7M4 4H5V5H4Z",
  lock: "M2 6H12V13H2ZM4 6V3L6 1H8L10 3V6M7 9V10",
};
