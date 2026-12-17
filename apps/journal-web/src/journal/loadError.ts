/** What went wrong while loading an encrypted file, so the page can say something useful. */
export type FileLoadKind = "missing" | "offline" | "download" | "decrypt" | "unavailable";

export class FileLoadError extends Error {
  kind: FileLoadKind;
  constructor(kind: FileLoadKind, message: string) {
    super(message);
    this.name = "FileLoadError";
    this.kind = kind;
  }
}

export function describeFileError(e: unknown): { kind: FileLoadKind; short: string; detail: string } {
  const kind = e instanceof FileLoadError ? e.kind : "unavailable";
  switch (kind) {
    case "missing":
      return { kind, short: "The file is missing from storage", detail: "Its encrypted copy isn't on the server any more." };
    case "offline":
      return { kind, short: "Couldn't reach the server", detail: "Check your connection, then try again." };
    case "download":
      return { kind, short: "Download failed", detail: "The server answered with an error. Try again in a moment." };
    case "decrypt":
      return { kind, short: "Couldn't decrypt this file", detail: "The key doesn't match the stored copy, or the file is damaged." };
    default:
      return { kind, short: "File unavailable", detail: "Something went wrong while loading this file." };
  }
}
