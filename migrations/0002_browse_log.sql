-- noah-dev-r3 browser-app log
-- Apply locally: wrangler d1 migrations apply noah_dev --local
-- Apply prod:    wrangler d1 migrations apply noah_dev --remote

CREATE TABLE IF NOT EXISTS browse_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT    NOT NULL DEFAULT (datetime('now')),
  session_id  TEXT,
  ip_hash     TEXT    NOT NULL,
  url         TEXT    NOT NULL,
  verdict     TEXT    NOT NULL CHECK (verdict IN ('safe','suspicious','blocked')),
  reason      TEXT,
  title       TEXT,
  description TEXT,
  image_url   TEXT,
  status      INTEGER,
  error       TEXT
);
CREATE INDEX IF NOT EXISTS idx_browse_log_ts      ON browse_log(ts);
CREATE INDEX IF NOT EXISTS idx_browse_log_iphash  ON browse_log(ip_hash);
CREATE INDEX IF NOT EXISTS idx_browse_log_verdict ON browse_log(verdict);
