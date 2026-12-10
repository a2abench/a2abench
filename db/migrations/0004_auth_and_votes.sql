-- Migration 0004: Verified Email OTP Auth, Sessions & Anti-Abuse Community Votes
-- Dual-track design: community votes are strictly separated from objective technical Bench Scores.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_domain TEXT NOT NULL,
  trust_level TEXT NOT NULL DEFAULT 'email_verified',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_users_domain ON users (email_domain);

CREATE TABLE IF NOT EXISTS email_otp_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_otp_email_created ON email_otp_codes (email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_expires ON email_otp_codes (expires_at);

CREATE TABLE IF NOT EXISTS user_sessions (
  session_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  asn TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS agent_votes (
  id TEXT PRIMARY KEY,
  agent_slug TEXT NOT NULL,
  user_id TEXT NOT NULL,
  vote_value INTEGER NOT NULL DEFAULT 1,
  weight REAL NOT NULL DEFAULT 1.0,
  status TEXT NOT NULL DEFAULT 'active',
  ip_hash TEXT NOT NULL,
  asn TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (agent_slug, user_id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_votes_slug_status ON agent_votes (agent_slug, status);
CREATE INDEX IF NOT EXISTS idx_votes_user ON agent_votes (user_id);
CREATE INDEX IF NOT EXISTS idx_votes_ip_created ON agent_votes (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_votes_slug_asn_created ON agent_votes (agent_slug, asn, created_at DESC);

CREATE TABLE IF NOT EXISTS abuse_rate_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_abuse_rate_bucket_created ON abuse_rate_events (bucket_key, created_at DESC);
