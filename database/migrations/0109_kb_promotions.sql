CREATE TABLE kb_promotions (
  id bigserial PRIMARY KEY,
  record_id text NOT NULL UNIQUE REFERENCES kb_records(record_id),
  actor text NOT NULL CHECK (btrim(actor) <> ''),
  ts timestamptz NOT NULL DEFAULT now(),
  from_state text NOT NULL CHECK (from_state IN ('CANDIDATE','BLOCKED')),
  to_state text NOT NULL CHECK (to_state='VERIFIED'),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  neutral_physical_spec boolean NOT NULL DEFAULT false,
  target_site text NOT NULL CHECK (target_site IN ('US','EU','GLOBAL')),
  reviewed_page text
);
