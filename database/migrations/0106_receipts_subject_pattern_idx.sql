CREATE INDEX CONCURRENTLY IF NOT EXISTS receipts_subject_pattern_idx ON receipts (subject text_pattern_ops);
