CREATE TABLE claims (
  claim_id text PRIMARY KEY,
  text text NOT NULL CHECK (btrim(text) <> ''),
  text_sha256 text NOT NULL CHECK (text_sha256=encode(sha256(convert_to(text,'UTF8')),'hex')),
  site text NOT NULL CHECK (site IN ('US','EU','GLOBAL'))
);
