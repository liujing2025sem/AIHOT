CREATE INDEX CONCURRENTLY IF NOT EXISTS audit_log_public_publish_draft_idx
  ON audit_log ((after->>'draft_id'))
  WHERE action='studio.publishing.receipt' AND after->>'status'='published' AND after->>'visibility'='public';
