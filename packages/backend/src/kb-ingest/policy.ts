export type Site = 'US' | 'EU' | 'GLOBAL';
export type Region = Site | 'US_EU' | 'UNSCOPED';
export type KbState = 'BLOCKED' | 'CANDIDATE' | 'VERIFIED' | 'RETIRED';
export interface GateConfig {
  unscopedRegionPolicy: 'block' | 'reviewed_physical_spec';
  promotionPolicy: 'originals_only' | 'originals_plus_top_three';
  emptySourceUrlCitationPolicy: 'block' | 'reviewed_owned_canonical';
  /** Audited public spec/Hub URL by record ID. No internal locators enter public citations. */
  canonicalCitations?: ReadonlyMap<string, string>;
}
export const strictPolicy: Readonly<GateConfig> = Object.freeze({
  unscopedRegionPolicy:'block', promotionPolicy:'originals_only', emptySourceUrlCitationPolicy:'block',
});
export const opusPreset: Readonly<GateConfig> = Object.freeze({
  unscopedRegionPolicy:'reviewed_physical_spec', promotionPolicy:'originals_plus_top_three',
  emptySourceUrlCitationPolicy:'reviewed_owned_canonical',
});

export function regionCompatible(scope: Region, site: Site, type: string, reviewedNeutral: boolean, policy: GateConfig) {
  if (scope === 'UNSCOPED') return policy.unscopedRegionPolicy === 'reviewed_physical_spec'
    && type === 'SPEC_PARAM' && reviewedNeutral === true;
  return scope === site || scope === 'GLOBAL' || (scope === 'US_EU' && site !== 'GLOBAL');
}
