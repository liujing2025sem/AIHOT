CREATE TABLE horizon_signals (
  id text PRIMARY KEY,
  document jsonb NOT NULL,
  state text NOT NULL DEFAULT 'inbox' CHECK (state IN ('inbox', 'saved', 'dismissed')),
  version integer NOT NULL DEFAULT 1,
  article_id text REFERENCES articles(id) ON DELETE SET NULL,
  published_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
