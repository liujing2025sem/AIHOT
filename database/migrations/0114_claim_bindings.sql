CREATE TABLE claim_bindings (
  claim_id text NOT NULL REFERENCES claims(claim_id),
  record_id text NOT NULL REFERENCES kb_records(record_id),
  PRIMARY KEY (claim_id,record_id)
);
