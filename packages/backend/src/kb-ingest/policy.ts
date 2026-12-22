import { SHA256_HEX } from '../lib/ids.ts';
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

export const QUARANTINED_MEDIA_RE = /(?:IMG-0006|IMG-0008|VID-0179|VID-0180|IMG-0046|CS-SRC-0873|CS-SRC-0903)/i;

export interface MediaLineageAssetInput {
  asset_id: string;
  source_origin: 'HOME_SQLITE_VAULT' | 'COMPANY_NAS_BAY0' | 'LOCAL_E_FACTORY' | 'DUCKDB_TOP30_MIRROR';
  source_sha256: string;
  derivative_sha256: string;
  webp_sha256: string;
  ocr_pixel_cjk_clean: boolean;
  exif_stripped: boolean;
  quarantine_state: 'APPROVED' | 'APPROVED_CROP_ONLY' | 'HOLD' | 'QUARANTINED';
  region_scope: Exclude<Region, 'UNSCOPED'>;
  vms_roadway_only: boolean;
  publishable: boolean;
}

export function validMediaHashes(asset: MediaLineageAssetInput) {
  return SHA256_HEX.test(asset.source_sha256)
    && SHA256_HEX.test(asset.derivative_sha256)
    && SHA256_HEX.test(asset.webp_sha256);
}

export function includesSite(scope: Exclude<Region, 'UNSCOPED'>, site: Site) {
  return scope === site || scope === 'GLOBAL' || (scope === 'US_EU' && site !== 'GLOBAL');
}

export function regionCompatible(scope: Region, site: Site, type: string, reviewedNeutral: boolean, policy: GateConfig) {
  if (scope === 'UNSCOPED') return policy.unscopedRegionPolicy === 'reviewed_physical_spec'
    && type === 'SPEC_PARAM' && reviewedNeutral === true;
  return includesSite(scope, site);
}
