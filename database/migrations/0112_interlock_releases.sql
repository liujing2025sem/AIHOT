CREATE TABLE interlock_releases (
  id text PRIMARY KEY,
  work_item_id text NOT NULL,
  artifact_id text NOT NULL,
  content_hash text NOT NULL,
  lane smallint NOT NULL,
  site text NOT NULL,
  gate_verdict text NOT NULL CHECK (gate_verdict='PASS'),
  gate_receipt_id text NOT NULL CHECK (btrim(gate_receipt_id) <> ''),
  owner_receipt_id text,
  template_touch_blocked boolean NOT NULL DEFAULT false CHECK (NOT template_touch_blocked),
  FOREIGN KEY (work_item_id,lane,site) REFERENCES interlock_work_items(id,lane,site),
  FOREIGN KEY (artifact_id,work_item_id,content_hash) REFERENCES interlock_artifacts(id,work_item_id,content_hash),
  CHECK (lane=1 OR (owner_receipt_id IS NOT NULL AND btrim(owner_receipt_id) <> '' AND owner_receipt_id <> gate_receipt_id))
);
