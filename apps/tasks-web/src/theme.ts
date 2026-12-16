import { useSyncExternalStore } from "react";

/** The look of the app. Colours live in CSS variables (see styles.css), so a theme is one attribute. */
export const THEMES = [
  { id: "auto", label: "Auto" },
  { id: "paper", label: "Paper" },
  { id: "sepia", label: "Sepia" },
  { id: "dark", label: "Dark" },
  { id: "nord", label: "Nord" },
  { id: "terminal", label: "Terminal" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

// All six apps share an origin. Resolve conflicting old preferences identically
// regardless of which app opens first.
const KEY = "prefill-theme";
const legacyKeys = ["prefill-notes-theme", "prefill-journal-theme", "prefill-tasks-theme"];
let sessionTheme: ThemeId | undefined;
const dark = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
const listeners = new Set<() => void>();

export function getTheme(): ThemeId {
  if (sessionTheme) return sessionTheme;
  try {
    for (const key of [KEY, ...legacyKeys]) {
      const saved = localStorage.getItem(key);
      const theme = THEMES.find((t) => t.id === saved);
      if (theme) return theme.id;
    }
  } catch {
    /* storage blocked: fall through to auto */
  }
  return "auto";
}

/** "auto" follows the system, so it resolves to one of the real themes. */
function resolve(id: ThemeId): Exclude<ThemeId, "auto"> {
  return id === "auto" ? (dark?.matches ? "dark" : "paper") : id;
}

export function applyTheme(id: ThemeId = getTheme()) {
  const root = document.documentElement;
  const resolved = resolve(id);
  if (root.dataset.theme !== resolved) root.dataset.theme = resolved;
  // the browser's own chrome (mobile address bar) follows along
  const paper = getComputedStyle(root).getPropertyValue("--color-paper").trim();
  if (paper) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", paper);
}

export function setTheme(id: ThemeId) {
  try {
    localStorage.setItem(KEY, id);
    sessionTheme = undefined;
  } catch {
    sessionTheme = id;
  }
  applyTheme(id);
  listeners.forEach((l) => l());
}

function refreshTheme() {
  applyTheme();
  listeners.forEach((l) => l());
}

window.addEventListener("storage", (event) => {
  if (event.key !== null && event.key !== KEY && !legacyKeys.includes(event.key)) return;
  if (event.key === KEY || event.key === null) sessionTheme = undefined;
  refreshTheme();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) refreshTheme();
});

dark?.addEventListener("change", () => {
  if (getTheme() === "auto") applyTheme("auto");
});

export function useTheme(): ThemeId {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getTheme,
    () => "auto",
  );
}
