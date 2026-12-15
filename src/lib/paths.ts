/**
 * prefill learn lives at prefill.here/learn (and can still be served at the root of its own
 * host by changing `base` in astro.config.mjs to '/'). These helpers keep every in-site link,
 * asset and generated URL under that base.
 */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** An in-site path ('/glossary/') as a browser path ('/learn/glossary/'). Anchors and external URLs pass through. */
export function withBase(path = '/') {
	if (!path.startsWith('/')) return path;
	return `${BASE}${path}`;
}

/** The in-site path without the base, for comparing against stored page URLs ('/learn/glossary/' -> '/glossary/'). */
export function withoutBase(pathname: string) {
	return pathname.startsWith(BASE) ? pathname.slice(BASE.length) || '/' : pathname || '/';
}
