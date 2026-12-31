-- Add the deals ledger to existing Umme Hiba D1 databases.
CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY,
  audit_id TEXT NOT NULL,
  domain TEXT,
  email TEXT,
  amount TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USDT',
  network TEXT NOT NULL,
  tx_hash TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
