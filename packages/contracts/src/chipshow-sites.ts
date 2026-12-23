// Thin compatibility facade delegating 100% to the active pack projection (@aihot/site/pack).
// Zero hardcoded brand domains live in packages/.
import { ACTIVE_PACK, packSiteForHostname } from '@aihot/site/pack';

import type { PackOwnedSite } from './industry-pack.ts';

export type PackReleaseKey = PackOwnedSite['releaseKey'];
export type PackSiteCode = PackOwnedSite['geoKey'];
export type ChipshowReleaseKey = PackReleaseKey;
export type ChipshowSiteCode = PackSiteCode;

const ownedSites = ACTIVE_PACK.slot1Identity.ownedSites;
function siteEntry(releaseKey: PackReleaseKey, geoKey: PackSiteCode) {
  return ownedSites.find(s => s.releaseKey === releaseKey || s.geoKey === geoKey)
    ?? { releaseKey, geoKey, ownedDomain: '', canonicalHost: '', label: releaseKey };
}

export const PACK_SITES = {
  GLOBAL: siteEntry('GLOBAL', 'global'),
  US: siteEntry('US', 'us'),
  EU: siteEntry('EU', 'eu'),
} as const;

export const CHIPSHOW_SITES = PACK_SITES;

export const PACK_SITE_CODES: readonly PackSiteCode[] = ownedSites.map(site => site.geoKey);
export const CHIPSHOW_SITE_CODES = PACK_SITE_CODES;
export const PACK_OWNED_DOMAINS: readonly string[] = ownedSites.map(site => site.ownedDomain);
export const CHIPSHOW_OWNED_DOMAINS = PACK_OWNED_DOMAINS;

export function isPackReleaseHost(site: PackReleaseKey, hostname: string): boolean {
  const entry = PACK_SITES[site];
  if (!entry.ownedDomain) return false;
  return hostname === entry.canonicalHost || hostname === entry.ownedDomain;
}
export const isChipshowReleaseHost = isPackReleaseHost;

export function packSiteForHost(hostname: string) {
  return packSiteForHostname(hostname);
}
export const chipshowSiteForHostname = packSiteForHost;

export function inferPackSiteFromUrl(raw: string): PackSiteCode | null {
  const url = URL.parse(raw);
  return url ? packSiteForHostname(url.hostname)?.geoKey ?? null : null;
}
export const inferChipshowSiteFromUrl = inferPackSiteFromUrl;

// Reserved preview hosts may be used for offline audits and isolated fixtures, never for live results.
export function productionSite(raw: string) {
  const url = URL.parse(raw);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port ||
    /(?:^|\.)(?:example|invalid|localhost|test)\.?$/i.test(url.hostname)) return null;
  return packSiteForHostname(url.hostname);
}

const primary = ACTIVE_PACK.slot1Identity.primaryCanonicalOrigin;
export const packBacklink = primary && primary.startsWith('https://') && productionSite(primary)
  ? new URL('/', primary).href : null;
