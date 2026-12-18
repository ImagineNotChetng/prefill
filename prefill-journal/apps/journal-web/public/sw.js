// prefill Journal service worker: makes the app installable and lets it open without a network.
// It only ever stores the app's own code (hashed /assets/*, icons) and the last app shell.
// Journal pages are never cached here: they come from /api, encrypted, and this worker never touches /api.
// Anything that isn't the app is left to the network.
const BASE = new URL("./", self.location.href).pathname; // e.g. "/journal/" — set from where this worker lives
const VERSION = "v1";
const ASSETS = `prefill-journal-assets-${VERSION}`;
const SHELL = `prefill-journal-shell-${VERSION}`;
const SHELL_KEY = BASE + "__app-shell";
const STATIC = ["manifest.webmanifest", "favicon.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"].map((f) => BASE + f);

self.addEventListener("install", (e) => {
  // Refresh install icons without evicting the offline app shell and its bundles.
  const files = STATIC.map((url) => new Request(url, { cache: "reload" }));
  e.waitUntil(caches.open(ASSETS).then((c) => c.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("prefill-journal-") && k !== ASSETS && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sharedAsset = url.pathname.startsWith("/notes/assets/");
  if (url.origin !== location.origin || (!url.pathname.startsWith(BASE) && !sharedAsset)) return;
  if (url.pathname.startsWith(BASE + "api/") || url.pathname.startsWith(BASE + "bugs/")) return;

  // Page loads: always ask the network (the server decides landing page or app), and keep the
  // latest app shell so the app still opens offline.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            copy.text().then((html) => {
              if (html.includes('name="prefill-app"')) caches.open(SHELL).then((c) => c.put(SHELL_KEY, new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
            });
          }
          return res;
        })
        .catch(() => caches.open(SHELL).then((c) => c.match(SHELL_KEY)).then((r) => r || Response.error())),
    );
    return;
  }

  // Hashed build files never change: cache first. Icons and the manifest: cache, refresh behind.
  const hashed = sharedAsset || url.pathname.startsWith(BASE + "assets/");
  if (!hashed && !STATIC.includes(url.pathname)) return;
  e.respondWith(
    caches.open(ASSETS).then(async (c) => {
      const hit = await c.match(req);
      const fresh = fetch(req).then((res) => {
        if (res.ok) c.put(req, res.clone());
        return res;
      });
      if (hit) {
        if (!hashed) e.waitUntil(fresh.catch(() => {}));
        return hit;
      }
      return fresh;
    }),
  );
});
