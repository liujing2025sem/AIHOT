CREATE INDEX CONCURRENTLY IF NOT EXISTS geo_hub_articles_pillar_score ON geo_hub_articles (pillar_id, geo_score DESC, published_at DESC);
