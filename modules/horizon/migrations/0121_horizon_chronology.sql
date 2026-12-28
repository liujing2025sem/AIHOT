CREATE INDEX CONCURRENTLY IF NOT EXISTS horizon_chronology ON horizon_signals (published_at DESC, id);
