CREATE TABLE kb_status_map (
  raw_status text PRIMARY KEY,
  normalized_state text NOT NULL CHECK (normalized_state IN ('BLOCKED','CANDIDATE','VERIFIED','RETIRED'))
);
