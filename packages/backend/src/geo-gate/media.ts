import { httpUrl } from '@aihot/contracts/studio-seo-geo';
import type { Site } from '../kb-ingest/policy.ts';

const SHA256_RE = /^[0-9a-f]{64}$/;
export const QUARANTINED_MEDIA_RE = /(?:IMG-0006|IMG-0008|VID-0179|VID-0180|IMG-0046|CS-SRC-0873|CS-SRC-0903)/i;

const mediaSiteHosts: Record<Site, readonly string[]> = {
  GLOBAL: ['www.chipshow.com', 'chipshow.com'],
  US: ['www.chipshowledusa.com', 'chipshowledusa.com'],
  EU: ['chipshow.eu', 'www.chipshow.eu'],
};

export interface BoundMediaAsset {
  asset_id: string;
  source_origin: 'HOME_SQLITE_VAULT' | 'COMPANY_NAS_BAY0' | 'LOCAL_E_FACTORY' | 'DUCKDB_TOP30_MIRROR';
  source_sha256: string;
  derivative_sha256: string;
  webp_sha256: string;
  ocr_pixel_cjk_clean: boolean;
  exif_stripped: boolean;
  quarantine_state: 'APPROVED' | 'APPROVED_CROP_ONLY' | 'HOLD' | 'QUARANTINED';
  region_scope: 'US' | 'EU' | 'US_EU' | 'GLOBAL';
  vms_roadway_only: boolean;
  publishable: boolean;
  public_jpg_url: string;
  public_webp_url: string;
  jsonld_sha256: string;
}

function mediaRegionCompatible(scope: BoundMediaAsset['region_scope'], site: Site) {
  return scope === 'GLOBAL' || scope === site || (scope === 'US_EU' && site !== 'GLOBAL');
}

function validMediaUrl(raw: string, site: Site, ext: '.jpg' | '.webp') {
  const parsed = httpUrl(raw);
  if (!parsed || parsed.protocol !== 'https:' || parsed.port) return false;
  if (site === 'EU' && parsed.hostname === 'www.chipshow.eu') return false;
  return mediaSiteHosts[site].includes(parsed.hostname)
    && parsed.pathname.startsWith('/media/figures/')
    && parsed.pathname.endsWith(ext);
}

export function mediaLineageFailures(
  assets: readonly BoundMediaAsset[],
  site: Site,
  isVmsTopic: boolean,
  requireMediaLineage: boolean,
): string[] {
  const errors = new Set<string>();
  if (requireMediaLineage && !assets.length) {
    errors.add('MEDIA_LINEAGE_MISSING');
    return [...errors];
  }
  for (const asset of assets) {
    if (
      !SHA256_RE.test(asset.source_sha256)
      || !SHA256_RE.test(asset.derivative_sha256)
      || !SHA256_RE.test(asset.webp_sha256)
      || !SHA256_RE.test(asset.jsonld_sha256)
    ) {
      errors.add('MEDIA_DUAL_HASH');
    }
    if (!asset.ocr_pixel_cjk_clean) errors.add('MEDIA_F7_OCR_CJK');
    if (!asset.exif_stripped) errors.add('MEDIA_EXIF_NOT_STRIPPED');
    if (
      !asset.publishable
      || !['APPROVED', 'APPROVED_CROP_ONLY'].includes(asset.quarantine_state)
      || QUARANTINED_MEDIA_RE.test(asset.asset_id)
    ) {
      errors.add('MEDIA_QUARANTINED');
    }
    if (!mediaRegionCompatible(asset.region_scope, site)) errors.add('MEDIA_REGION');
    if (asset.vms_roadway_only && !isVmsTopic) errors.add('MEDIA_VMS_MISUSE');
    if (
      !validMediaUrl(asset.public_jpg_url, site, '.jpg')
      || !validMediaUrl(asset.public_webp_url, site, '.webp')
    ) {
      errors.add('MEDIA_SITE_URL');
    }
  }
  return [...errors];
}
