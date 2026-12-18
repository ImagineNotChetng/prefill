import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles.css";
import { App } from "./App";
import { countVisit } from "./count";

const root = document.getElementById("root")!;
const page = (
  <StrictMode>
    <App />
  </StrictMode>
);
// The built page arrives already rendered (src/prerender.tsx); the dev server's is empty.
if (root.hasChildNodes()) hydrateRoot(root, page);
else createRoot(root).render(page);
countVisit();

// Production serves the app's worker and install assets on this same origin.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // The page still works when the browser blocks service workers.
    });
  });
}
