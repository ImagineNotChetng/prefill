/** Pixel-art blank page used by Notes' empty desk and empty sidebar. */
export function NotesArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 34 22" aria-hidden="true" shapeRendering="crispEdges" className={className}>
      <g transform="translate(1 1)" fill="var(--color-hair)" opacity=".85">
        <path d="M7 5h16v14H7z" />
        <path d="M8 4h14v1H8zM7 5h1v1H7zM22 5h1v1h-1zM6 6h1v12H6zM23 6h1v12h-1zM7 18h1v1H7zM22 18h1v1h-1zM8 19h14v1H8z" />
      </g>
      <path fill="var(--color-paper)" d="M7 5h16v14H7z" />
      <path
        fill="currentColor"
        d="M8 4h14v1H8zM7 5h1v1H7zM22 5h1v1h-1zM6 6h1v12H6zM23 6h1v12h-1zM7 18h1v1H7zM22 18h1v1h-1zM8 19h14v1H8zM9 7h9v2H9zM9 11h12v1H9zM9 13h9v1H9zM9 15h5v1H9zM3 7h1v3H3zM2 8h3v1H2zM29 5h1v3h-1zM28 6h3v1h-3zM2 15h1v1H2zM30 16h1v1h-1z"
      />
    </svg>
  );
}
