CREATE TABLE kb_derived_atoms (
  atom_id text PRIMARY KEY CHECK (btrim(atom_id) <> ''),
  parent_record_id text NOT NULL REFERENCES kb_records(record_id),
  atom_type text NOT NULL CHECK (atom_type IN ('SPEC_PARAM','ANSWER')),
  snippet_text text NOT NULL CHECK (btrim(snippet_text) <> ''),
  snippet_sha256 text NOT NULL CHECK (snippet_sha256 ~ '^[0-9a-f]{64}$'),
  region_scope text NOT NULL CHECK (region_scope IN ('US','EU','US_EU','GLOBAL')),
  canonical_url text NOT NULL CHECK (canonical_url ~ '^https://(?:www\.)?chipshow(?:ledusa)?\.(?:com|eu)/.+'),
  reviewer text NOT NULL CHECK (btrim(reviewer) <> ''),
  publishable boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
