CREATE TABLE interlock_artifacts (
  id text PRIMARY KEY,
  work_item_id text NOT NULL REFERENCES interlock_work_items(id),
  content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  UNIQUE (id,work_item_id,content_hash)
);
