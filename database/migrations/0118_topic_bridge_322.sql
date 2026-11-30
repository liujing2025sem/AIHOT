CREATE TABLE topic_bridge_322 (
  question_id text PRIMARY KEY CHECK (question_id ~ '^CS-(?:KBQ|GEO)-[A-Z0-9-]+$'),
  slug text NOT NULL CHECK (btrim(slug) <> ''),
  owner_site text NOT NULL CHECK (owner_site IN ('US','EU','GLOBAL')),
  source_sqlite_sha256 text NOT NULL CHECK (source_sqlite_sha256 ~ '^[0-9a-f]{64}$'),
  bridge_mode text NOT NULL DEFAULT 'READ_ONLY_MIRROR' CHECK (bridge_mode = 'READ_ONLY_MIRROR'),
  topic_status text NOT NULL CHECK (topic_status IN ('READY_FOR_REVIEW','DRAFT_PENDING_LAB_EVIDENCE','QUEUED','HOLD')),
  is_vms_topic boolean NOT NULL DEFAULT false,
  community_signal_scope text NOT NULL DEFAULT 'TOPIC_ONLY' CHECK (community_signal_scope = 'TOPIC_ONLY'),
  work_item_id text REFERENCES interlock_work_items(id),
  synced_at timestamptz NOT NULL DEFAULT now()
);
