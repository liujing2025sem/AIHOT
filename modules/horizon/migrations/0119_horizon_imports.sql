CREATE TABLE horizon_imports (
  id text PRIMARY KEY,
  label text NOT NULL,
  received integer NOT NULL,
  added integer NOT NULL,
  refreshed integer NOT NULL,
  skipped integer NOT NULL,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
