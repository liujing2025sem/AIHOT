import type { ChipshowReleaseKey } from '@aihot/contracts/chipshow-sites';
export * from '@aihot/contracts/chipshow-sites';
export type Site = ChipshowReleaseKey;
export type Region = Site | 'US_EU' | 'UNSCOPED';
export type KbState = 'BLOCKED' | 'CANDIDATE' | 'VERIFIED' | 'RETIRED';
export interface GateConfig {
  unscopedRegionPolicy: 'block' | 'reviewed_physical_spec';
  promotionPolicy: 'originals_only' | 'originals_plus_top_three';
  emptySourceUrlCitationPolicy: 'block' | 'reviewed_owned_canonical';
  /** Audited public spec/Hub URL by record ID. No internal locators enter public citations. */
  canonicalCitations?: ReadonlyMap<string, string>;
  /** Wave-12 v2.2 enforcement: require at least one F7 dual-hash verified media asset bound to the release. */
  requireMediaLineage?: boolean;
}
export const strictPolicy: Readonly<GateConfig> = Object.freeze({
  unscopedRegionPolicy:'block', promotionPolicy:'originals_only', emptySourceUrlCitationPolicy:'block',
  requireMediaLineage:false,
});
export const opusPreset: Readonly<GateConfig> = Object.freeze({
  unscopedRegionPolicy:'reviewed_physical_spec', promotionPolicy:'originals_plus_top_three',
  emptySourceUrlCitationPolicy:'reviewed_owned_canonical',
  requireMediaLineage:false,
});
export const wave12InterlockPreset: Readonly<GateConfig> = Object.freeze({
  unscopedRegionPolicy:'reviewed_physical_spec', promotionPolicy:'originals_plus_top_three',
  emptySourceUrlCitationPolicy:'reviewed_owned_canonical',
  requireMediaLineage:true,
});

export function regionCompatible(scope: Region, site: Site, type: string, reviewedNeutral: boolean, policy: GateConfig) {
  if (scope === 'UNSCOPED') return policy.unscopedRegionPolicy === 'reviewed_physical_spec'
    && type === 'SPEC_PARAM' && reviewedNeutral === true;
  return scope === site || scope === 'GLOBAL' || (scope === 'US_EU' && site !== 'GLOBAL');
}
