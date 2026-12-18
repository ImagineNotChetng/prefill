/** The app lives under its own path on the prefill origin: /notes/, /journal/, /tasks/. */
/** This app's id on the prefill origin: its path and its id in the accounts APPS list. */
export const APP_ID = "journal";

export const BASE = import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;

/** An app path (like "/login") as a full address on this origin. */
export const appPath = (path = "/") => `${BASE}${path.replace(/^\/+/, "")}`;

/** The current in-app path without the base: "/notes/login" → "/login", "/notes/" → "/". */
export function routePath(pathname = location.pathname): string {
  const root = BASE.slice(0, -1);
  if (pathname === root) return "/";
  return pathname.startsWith(BASE) ? `/${pathname.slice(BASE.length)}` : pathname;
}
