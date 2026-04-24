-- noah-dev-r3 initial schema
-- Apply locally: wrangler d1 migrations apply noah_dev --local
-- Apply prod:    wrangler d1 migrations apply noah_dev --remote

CREATE TABLE IF NOT EXISTS visits (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT    NOT NULL DEFAULT (datetime('now')),
  ip_hash     TEXT    NOT NULL,
  user_agent  TEXT,
  path        TEXT    NOT NULL,
  referrer    TEXT,
  country     TEXT,
  city        TEXT,
  is_bot      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_visits_ts     ON visits(ts);
CREATE INDEX IF NOT EXISTS idx_visits_iphash ON visits(ip_hash);
CREATE INDEX IF NOT EXISTS idx_visits_path   ON visits(path);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id            TEXT    PRIMARY KEY,
  started_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  last_at       TEXT    NOT NULL DEFAULT (datetime('now')),
  ip_hash       TEXT    NOT NULL,
  user_agent    TEXT,
  country       TEXT,
  msg_count     INTEGER NOT NULL DEFAULT 0,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  first_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_started ON chat_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_sessions_iphash  ON chat_sessions(ip_hash);

CREATE TABLE IF NOT EXISTS chat_messages (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id          TEXT    NOT NULL,
  turn_index          INTEGER NOT NULL,
  role                TEXT    NOT NULL CHECK (role IN ('user','assistant','system')),
  content             TEXT    NOT NULL,
  ts                  TEXT    NOT NULL DEFAULT (datetime('now')),
  model               TEXT,
  request_id          TEXT,
  stop_reason         TEXT,
  input_tokens        INTEGER,
  output_tokens       INTEGER,
  cache_read_tokens   INTEGER,
  cache_create_tokens INTEGER,
  latency_ms          INTEGER,
  error               TEXT,
  FOREIGN KEY (session_id) REFERENCES chat_sessions(id)
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON chat_messages(session_id, turn_index);
CREATE INDEX IF NOT EXISTS idx_messages_ts      ON chat_messages(ts);

-- D1-backed session storage (for the admin login cookie). The noahOS chat
-- visitor gets a separate lightweight cookie (chat_session_id) which doesn't
-- need server-side storage.
CREATE TABLE IF NOT EXISTS session_store (
  id         TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_store_expires ON session_store(expires_at);
