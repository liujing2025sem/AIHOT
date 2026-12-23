// Pure browser-safe projection of the active industry pack.
// Generated from packs/<packId>/pack.json by scripts/aihot-pack.ts.
// Never imports @aihot/contracts or node:* at runtime.
export { ACTIVE_PACK, ACTIVE_PACK_ID, PACK_SOURCE_SHA256 } from './selected-pack.ts';
import { ACTIVE_PACK } from './selected-pack.ts';

// Only the original installation may register an unmarked database. A delivery mode is not proof of ownership.
export const LEGACY_INSTALLATION_PACK_ID: string = 'chipshow';

export type ActivePack = typeof ACTIVE_PACK;
export type ActiveOwnedSite = (typeof ACTIVE_PACK)['slot1Identity']['ownedSites'][number];

export function packRegExp(spec: { readonly source: string; readonly flags?: string }): RegExp {
  return new RegExp(spec.source, spec.flags ?? 'i');
}

export function packSiteForHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return ACTIVE_PACK.slot1Identity.ownedSites.find(
    site => host === site.ownedDomain || host.endsWith('.' + site.ownedDomain),
  );
}

export function packSiteByGeoKey(geoKey: string) {
  return ACTIVE_PACK.slot1Identity.ownedSites.find(site => site.geoKey === geoKey);
}

export function packSiteByReleaseKey(releaseKey: string) {
  return ACTIVE_PACK.slot1Identity.ownedSites.find(site => site.releaseKey === releaseKey);
}
