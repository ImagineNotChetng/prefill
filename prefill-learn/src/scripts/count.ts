/**
 * Counts a visit to this public page in prefill's own analytics (Umami). A few lines of our own
 * instead of a loaded script, so no code from another host runs here. No cookies; nothing is sent from other hosts (dev, self-hosted copies) or when the
 * browser asks not to be tracked.
 */
const SITE = "2c1f4d10-7a51-4c1e-9a43-70a1f0d5a005";
const HOST = "prefill.here";
const PATH = "/learn";

export function countVisit() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (location.hostname !== HOST || !location.pathname.startsWith(PATH) || nav.globalPrivacyControl || nav.doNotTrack === "1") return;
  const payload = {
    website: SITE,
    hostname: HOST,
    url: location.pathname,
    // the site someone came from, never the full address
    referrer: document.referrer ? new URL(document.referrer).origin : "",
    title: document.title,
    language: nav.language,
    screen: `${screen.width}x${screen.height}`,
  };
  void fetch("https://stats.prefill.here/api/send", {
    method: "POST",
    credentials: "omit",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "event", payload }),
  }).catch(() => {});
}
