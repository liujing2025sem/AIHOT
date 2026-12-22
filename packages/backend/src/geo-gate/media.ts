import { isChipshowReleaseHost } from '@aihot/contracts/chipshow-sites';
import { httpUrl } from '@aihot/contracts/studio-seo-geo';
import { SHA256_HEX } from '../lib/ids.ts';
import { includesSite, QUARANTINED_MEDIA_RE, validMediaHashes, type MediaLineageAssetInput, type Site } from '../kb-ingest/policy.ts';
import type { ArtifactMediaBindingInput } from '../kb-ingest/media-lineage.ts';

export type BoundMediaAsset = MediaLineageAssetInput &
  Pick<ArtifactMediaBindingInput, 'public_jpg_url' | 'public_webp_url' | 'jsonld_sha256'>;

function validMediaUrl(raw: string, site: Site, ext: '.jpg' | '.webp') {
  const parsed = httpUrl(raw);
  if (!parsed || parsed.protocol !== 'https:' || parsed.port) return false;
  return isChipshowReleaseHost(site, parsed.hostname)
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
    if (!validMediaHashes(asset) || !SHA256_HEX.test(asset.jsonld_sha256)) {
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
    if (!includesSite(asset.region_scope, site)) errors.add('MEDIA_REGION');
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
