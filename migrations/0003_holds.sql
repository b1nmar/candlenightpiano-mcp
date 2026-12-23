-- 15-minute holds while a visitor fills in the web booking form (one row per session). They expire by comparing expires_at.
CREATE TABLE IF NOT EXISTS holds (
  token TEXT NOT NULL,
  visitor TEXT NOT NULL,             -- short hash of the visitor's network, only to cap holds per visitor
  expires_at INTEGER NOT NULL,
  date TEXT NOT NULL,                -- local YYYY-MM-DD (Europe/Madrid)
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  PRIMARY KEY (token, start_ms)
);
CREATE INDEX IF NOT EXISTS idx_holds_date ON holds(date);
