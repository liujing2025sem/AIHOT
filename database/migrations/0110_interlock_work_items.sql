CREATE TABLE interlock_work_items (
  id text PRIMARY KEY,
  lane smallint NOT NULL CHECK (lane IN (1,2)),
  site text NOT NULL CHECK (site IN ('US','EU','GLOBAL')),
  region text NOT NULL CHECK (region IN ('US','EU','GLOBAL') AND region=site),
  state text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN','IN_REVIEW','APPROVED','RELEASED','BLOCKED','DERAILED')),
  template_touch_blocked boolean NOT NULL DEFAULT false,
  CHECK (NOT template_touch_blocked OR state='DERAILED'),
  UNIQUE (id, lane, site)
);
