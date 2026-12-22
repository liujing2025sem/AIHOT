CREATE TABLE artifact_media_bindings (
  artifact_id text NOT NULL REFERENCES interlock_artifacts(id),
  asset_id text NOT NULL REFERENCES media_lineage_assets(asset_id),
  article_is_vms boolean NOT NULL DEFAULT false,
  public_jpg_url text NOT NULL CHECK (public_jpg_url ~ '^https://(?:www\.)?chipshow(?:ledusa)?\.(?:com|eu)/media/figures/[a-z0-9][a-z0-9_.-]*\.jpg$'),
  public_webp_url text NOT NULL CHECK (public_webp_url ~ '^https://(?:www\.)?chipshow(?:ledusa)?\.(?:com|eu)/media/figures/[a-z0-9][a-z0-9_.-]*\.webp$'),
  jsonld_sha256 text NOT NULL CHECK (jsonld_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (artifact_id, asset_id)
);
