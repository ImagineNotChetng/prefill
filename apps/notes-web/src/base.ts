/** The app lives under its own path on the prefill origin: /notes/, /journal/, /tasks/. */
/** This app's id on the prefill origin: its path and its id in the accounts APPS list. */
const route = location.pathname.split("/")[1];
export const APP_ID = route === "drive" || route === "docs" || route === "sheets" ? route : "notes";
export const BASE = "/" + APP_ID + "/";
export const APP_NAME = APP_ID[0].toUpperCase() + APP_ID.slice(1);
document.title = "prefill " + APP_NAME;

/** An app path (like "/login") as a full address on this origin. */
export const appPath = (path = "/") => `${BASE}${path.replace(/^\/+/, "")}`;

/** The current in-app path without the base: "/notes/login" → "/login", "/notes/" → "/". */
export function routePath(pathname = location.pathname): string {
  const root = BASE.slice(0, -1);
  if (pathname === root) return "/";
  return pathname.startsWith(BASE) ? `/${pathname.slice(BASE.length)}` : pathname;
}
