import type { Content, Page } from "./types";

export function hasPageContent(page: Page) {
  return Boolean(page.body.trim() || page.prints?.length || page.doodle?.length || page.removed?.length);
}

// Compare the entire saved payload, including attachments and metadata.
// A lost response may have left an earlier local draft on the server.
export function matchesSave(remote: Content, current: Content, uncertain?: Set<string>) {
  const saved = JSON.stringify(remote);
  return saved === JSON.stringify(current) || !!uncertain?.has(saved);
}
