import { useEffect, useState } from "react";
import { fileKind, fileUrl } from "../journal/files";
import { MOODS, type CustomMood, type FileRec, type Print } from "../journal/types";

export type MoodInfo = { id: string; label: string; color: string };

/** Look up a mood by id in the built-in and custom sets. */
export function moodOf(id: string | undefined, custom: CustomMood[] = []): MoodInfo | undefined {
  if (!id) return undefined;
  return ([...MOODS, ...custom] as MoodInfo[]).find((m) => m.id === id);
}

/** A tiny encrypted photo thumbnail, decrypted on this device. Renders nothing until it loads. */
export function PhotoThumb({ id, rec, size = 22, className = "" }: { id: string; rec?: FileRec; size?: number; className?: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let live = true;
    setUrl("");
    if (!rec || fileKind(rec.mime, rec.name) !== "image") return;
    fileUrl(id, rec).then(
      (u) => live && setUrl(u),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [id, rec]);
  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      className={`cal-thumb ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

/** The image prints on a page, newest first. */
export function photoPrints(prints: Print[] | undefined, files: Map<string, { data: FileRec }>): Print[] {
  return (prints ?? []).filter((p) => {
    const rec = files.get(p.file)?.data;
    return !!rec && fileKind(rec.mime, rec.name) === "image";
  });
}
