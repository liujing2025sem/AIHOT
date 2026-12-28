CREATE TABLE horizon_ballots (
  review_id uuid NOT NULL REFERENCES horizon_reviews(id),
  voter text NOT NULL,
  choices jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, voter)
);
