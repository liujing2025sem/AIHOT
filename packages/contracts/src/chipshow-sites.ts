export const CHIPSHOW_SITES = {
  GLOBAL: { releaseKey: 'GLOBAL', geoKey: 'global', ownedDomain: 'chipshow.com', canonicalHost: 'www.chipshow.com' },
  US: { releaseKey: 'US', geoKey: 'us', ownedDomain: 'chipshowledusa.com', canonicalHost: 'www.chipshowledusa.com' },
  EU: { releaseKey: 'EU', geoKey: 'eu', ownedDomain: 'chipshow.eu', canonicalHost: 'chipshow.eu' },
} as const;

export type ChipshowReleaseKey = keyof typeof CHIPSHOW_SITES;
export type ChipshowSiteCode = (typeof CHIPSHOW_SITES)[ChipshowReleaseKey]['geoKey'];
const sites = Object.values(CHIPSHOW_SITES);
export const CHIPSHOW_SITE_CODES = sites.map(site => site.geoKey);
export const CHIPSHOW_OWNED_DOMAINS = sites.map(site => site.ownedDomain);

export function isChipshowReleaseHost(site: ChipshowReleaseKey, hostname: string): boolean {
  const { canonicalHost, ownedDomain } = CHIPSHOW_SITES[site];
  return hostname === canonicalHost || hostname === ownedDomain;
}

export function chipshowSiteForHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return sites.find(site => host === site.ownedDomain || host.endsWith('.' + site.ownedDomain));
}

export function inferChipshowSiteFromUrl(raw: string): ChipshowSiteCode | null {
  const url = URL.parse(raw);
  return url ? chipshowSiteForHostname(url.hostname)?.geoKey ?? null : null;
}
