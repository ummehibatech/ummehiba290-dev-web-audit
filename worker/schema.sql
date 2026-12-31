CREATE TABLE IF NOT EXISTS contacted_leads (domain TEXT PRIMARY KEY,email TEXT NOT NULL,score INT NOT NULL,status TEXT NOT NULL DEFAULT 'sent',sent_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS prospects (domain TEXT PRIMARY KEY,email TEXT NOT NULL,name TEXT,score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),consent INTEGER NOT NULL DEFAULT 0 CHECK(consent IN (0,1)),consented_at TEXT);
CREATE INDEX IF NOT EXISTS idx_prospects_eligible ON prospects(consent,score,consented_at);
CREATE TABLE IF NOT EXISTS outreach_claims (domain TEXT PRIMARY KEY,claimed_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS unsubscribes (email TEXT PRIMARY KEY,created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS agent_events (id INTEGER PRIMARY KEY AUTOINCREMENT,agent TEXT,event TEXT NOT NULL,created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_agent_events_created_at ON agent_events(created_at);
CREATE TABLE IF NOT EXISTS payments (tx_hash TEXT PRIMARY KEY,audit_id TEXT NOT NULL,domain TEXT,email TEXT,amount TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS inbound_messages (message_id TEXT PRIMARY KEY,email TEXT NOT NULL,domain TEXT,received_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS deals (id TEXT PRIMARY KEY,audit_id TEXT NOT NULL,domain TEXT,email TEXT,amount TEXT NOT NULL,currency TEXT NOT NULL DEFAULT 'USDT',network TEXT NOT NULL,tx_hash TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS audit_requests (audit_id TEXT PRIMARY KEY,domain TEXT NOT NULL,name TEXT,email TEXT,performance_score INTEGER,metrics_json TEXT NOT NULL,marketing_consent INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT (datetime('now')));
