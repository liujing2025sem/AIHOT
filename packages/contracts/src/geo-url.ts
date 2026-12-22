// A page, a source fragment and an attributed backlink have different identities.
// Filter tracking here only. Never use these keys to grant a site or a GSC property access.
const tracking = /^utm_|^(?:gclid|gbraid|wbraid|fbclid|msclkid|mc_cid|mc_eid|yclid|_hsenc|_hsmi|igshid|si)$/i;

function clean(raw: string) {
  // Percent-encoded bytes have case-insensitive hex digits. Keep the path itself case-sensitive.
  const u = new URL(raw.replace(/%[0-9a-f]{2}/gi, byte => byte.toUpperCase()));
  for (const key of new Set(u.searchParams.keys())) {
    if (tracking.test(key)) u.searchParams.delete(key);
  }
  return u;
}

export function citationHost(hostname: string) {
  return hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

// Backlink validation preserves the actual origin and URLSearchParams ordering.
export function normalizedGeoUrl(raw: string) {
  const u = clean(raw);
  u.searchParams.sort();
  return u.origin + (u.pathname.replace(/\/+$/, '') || '/') + u.search;
}

// Page keys keep model and language selectors. The sort also preserves historical channel IDs.
function page(u: URL) {
  const query = new URLSearchParams([...u.searchParams].sort(([a], [b]) => a.localeCompare(b, 'en'))).toString();
  const host = citationHost(u.hostname) + (u.port ? ':' + u.port : '');
  return host + u.pathname.replace(/\/+$/, '') + (query ? '?' + query : '');
}

export function geoPageKey(raw: string) {
  return page(clean(raw));
}

// An approved fact can point at one specific section within a page.
export function canonicalUrl(raw: string) {
  const u = clean(raw);
  const fragment = u.hash.split(':~:text=')[0];
  return page(u) + (fragment === '#' ? '' : fragment);
}
