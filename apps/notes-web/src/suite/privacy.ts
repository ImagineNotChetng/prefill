import { useEffect, useState } from "react";

/** Privacy choices for Home and previews, kept on this device only. */
export type HomePrivacy = {
  /** Show journal excerpts on Home. Off by default. */
  journalPreviews: boolean;
  /** Conceal previews across the suite (Home cards, listing thumbnails). */
  privateMode: boolean;
};

const KEY = "prefill-home-privacy";
const EVENT = "prefill-privacy";

export function loadPrivacy(): HomePrivacy {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return { journalPreviews: v?.journalPreviews === true, privateMode: v?.privateMode === true };
  } catch {
    return { journalPreviews: false, privateMode: false };
  }
}

export function savePrivacy(next: HomePrivacy) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  try {
    dispatchEvent(new CustomEvent(EVENT, { detail: next }));
  } catch {
    /* ignore */
  }
}

export const isPrivateMode = () => loadPrivacy().privateMode;

/** Re-renders when Private mode is switched on or off in any suite app. */
export function usePrivateMode(): boolean {
  const [on, setOn] = useState(isPrivateMode);
  useEffect(() => {
    const sync = () => setOn(isPrivateMode());
    addEventListener(EVENT, sync);
    addEventListener("storage", sync);
    return () => {
      removeEventListener(EVENT, sync);
      removeEventListener("storage", sync);
    };
  }, []);
  return on;
}
