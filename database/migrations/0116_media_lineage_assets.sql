CREATE TABLE media_lineage_assets (
  asset_id text PRIMARY KEY CHECK (btrim(asset_id) <> ''),
  source_origin text NOT NULL CHECK (source_origin IN ('HOME_SQLITE_VAULT','COMPANY_NAS_BAY0','LOCAL_E_FACTORY','DUCKDB_TOP30_MIRROR')),
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  derivative_sha256 text NOT NULL CHECK (derivative_sha256 ~ '^[0-9a-f]{64}$'),
  webp_sha256 text NOT NULL CHECK (webp_sha256 ~ '^[0-9a-f]{64}$'),
  ocr_pixel_cjk_clean boolean NOT NULL DEFAULT false,
  exif_stripped boolean NOT NULL DEFAULT false,
  quarantine_state text NOT NULL DEFAULT 'HOLD' CHECK (quarantine_state IN ('APPROVED','APPROVED_CROP_ONLY','HOLD','QUARANTINED')),
  region_scope text NOT NULL CHECK (region_scope IN ('US','EU','US_EU','GLOBAL')),
  vms_roadway_only boolean NOT NULL DEFAULT false,
  publishable boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    NOT publishable OR (
      ocr_pixel_cjk_clean
      AND exif_stripped
      AND quarantine_state IN ('APPROVED','APPROVED_CROP_ONLY')
      AND asset_id !~* '(?:IMG-0006|IMG-0008|VID-0179|VID-0180|IMG-0046|CS-SRC-0873|CS-SRC-0903)'
    )
  )
);
