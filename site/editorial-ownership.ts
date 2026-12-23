import { ACTIVE_PACK } from './pack.ts';

const indepSites: readonly string[] = ACTIVE_PACK.slot1Identity.independentWritingSites;
export const independentWritingSite: string = indepSites[0] ?? '';
export const editorialOwnedDomains: readonly string[] = [
  ...ACTIVE_PACK.slot1Identity.ownedSites.map(s => s.ownedDomain),
  ...ACTIVE_PACK.slot1Identity.independentWritingSites,
];

export function writingBrand(site?: string) {
  if (independentWritingSite && site === independentWritingSite) {
    const raw = ACTIVE_PACK.slot1Identity.brandFolderMap.independent;
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return ACTIVE_PACK.brandName;
}

export function writingProfile(site: string) {
  if (!editorialOwnedDomains.some(domain => domain === site)) return;
  return independentWritingSite && site === independentWritingSite
    ? ACTIVE_PACK.slot1Identity.writingProfileIds.independent
    : ACTIVE_PACK.slot1Identity.writingProfileIds.owned;
}

export function pageOwnership(url: string, domains: readonly string[] = editorialOwnedDomains): 'own' | 'competitor' | 'unknown' {
  if (!domains.length) return 'unknown';
  try {
    const host = new URL(url).hostname.toLowerCase();
    return domains.some(d => {
      const domain = d.toLowerCase().replace(/^www\./, '');
      return host === domain || host.endsWith('.' + domain);
    }) ? 'own' : 'competitor';
  } catch {
    return 'unknown';
  }
}
