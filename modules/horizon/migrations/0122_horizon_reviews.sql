CREATE TABLE horizon_reviews (
  id uuid PRIMARY KEY,
  packet jsonb NOT NULL,
  code text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  candidates jsonb,
  CHECK (candidates IS NULL OR jsonb_array_length(candidates) = 2)
);
