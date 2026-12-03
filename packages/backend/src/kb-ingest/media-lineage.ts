import type postgres from 'postgres';
import { QUARANTINED_MEDIA_RE } from '../geo-gate/media.ts';
import { storeDerivativePreview } from './media-preview.ts';

const SHA256_RE = /^[0-9a-f]{64}$/;

export interface MediaLineageAssetInput {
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
}

export interface ArtifactMediaBindingInput {
  artifact_id: string;
  asset_id: string;
  article_is_vms: boolean;
  public_jpg_url: string;
  public_webp_url: string;
  jsonld_sha256: string;
}

export async function registerMediaLineageAsset(db: postgres.Sql, asset: MediaLineageAssetInput, localJpg?: Uint8Array) {
  if (
    !SHA256_RE.test(asset.source_sha256)
    || !SHA256_RE.test(asset.derivative_sha256)
    || !SHA256_RE.test(asset.webp_sha256)
  ) {
    throw Error('Dual-hash media lineage requires 64-hex source, derivative JPG, and WebP SHA-256');
  }
  if (asset.publishable && QUARANTINED_MEDIA_RE.test(asset.asset_id)) {
    throw Error('Quarantined asset cannot be marked publishable: ' + asset.asset_id);
  }
  if (localJpg) await storeDerivativePreview(asset.derivative_sha256, localJpg);
  const [row] = await db`
    INSERT INTO media_lineage_assets
      (asset_id, source_origin, source_sha256, derivative_sha256, webp_sha256,
       ocr_pixel_cjk_clean, exif_stripped, quarantine_state, region_scope,
       vms_roadway_only, publishable)
    VALUES
      (${asset.asset_id}, ${asset.source_origin}, ${asset.source_sha256},
       ${asset.derivative_sha256}, ${asset.webp_sha256}, ${asset.ocr_pixel_cjk_clean},
       ${asset.exif_stripped}, ${asset.quarantine_state}, ${asset.region_scope},
       ${asset.vms_roadway_only}, ${asset.publishable})
    ON CONFLICT (asset_id) DO UPDATE SET
      source_sha256 = EXCLUDED.source_sha256,
      derivative_sha256 = EXCLUDED.derivative_sha256,
      webp_sha256 = EXCLUDED.webp_sha256,
      ocr_pixel_cjk_clean = EXCLUDED.ocr_pixel_cjk_clean,
      exif_stripped = EXCLUDED.exif_stripped,
      quarantine_state = EXCLUDED.quarantine_state,
      region_scope = EXCLUDED.region_scope,
      vms_roadway_only = EXCLUDED.vms_roadway_only,
      publishable = EXCLUDED.publishable,
      updated_at = now()
    RETURNING asset_id, source_sha256, derivative_sha256, ocr_pixel_cjk_clean, publishable`;
  return row;
}

export async function bindArtifactMedia(db: postgres.Sql, binding: ArtifactMediaBindingInput) {
  if (!SHA256_RE.test(binding.jsonld_sha256)) throw Error('Invalid jsonld_sha256');
  const [row] = await db`
    INSERT INTO artifact_media_bindings
      (artifact_id, asset_id, article_is_vms, public_jpg_url, public_webp_url, jsonld_sha256)
    VALUES
      (${binding.artifact_id}, ${binding.asset_id}, ${binding.article_is_vms},
       ${binding.public_jpg_url}, ${binding.public_webp_url}, ${binding.jsonld_sha256})
    ON CONFLICT (artifact_id, asset_id) DO UPDATE SET
      article_is_vms = EXCLUDED.article_is_vms,
      public_jpg_url = EXCLUDED.public_jpg_url,
      public_webp_url = EXCLUDED.public_webp_url,
      jsonld_sha256 = EXCLUDED.jsonld_sha256
    RETURNING artifact_id, asset_id`;
  return row;
}
