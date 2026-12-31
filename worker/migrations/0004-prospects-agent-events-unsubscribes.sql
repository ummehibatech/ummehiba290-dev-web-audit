-- D1 schema required by the consent-based prospect scout and agent telemetry.
-- Existing prospects are never granted consent by this migration.
CREATE TABLE IF NOT EXISTS prospects (
  domain TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  consent INTEGER NOT NULL DEFAULT 0 CHECK (consent IN (0, 1)),
  consented_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_prospects_eligible
  ON prospects(consent, score, consented_at);
CREATE TABLE IF NOT EXISTS agent_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent TEXT,
  event TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_agent_events_created_at
  ON agent_events(created_at);
CREATE TABLE IF NOT EXISTS unsubscribes (
  email TEXT PRIMARY KEY,
  created_at TEXT DEFAULT (datetime('now'))
);
