-- A2ABench D1 Schema v1.0
-- Stores verified & community-submitted A2A agents, live probe runs,
-- moderation submissions, x402 payment receipts, and AI training attribution acknowledgments.

CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_url TEXT NOT NULL,
  card_url TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  category TEXT NOT NULL,
  verification_tier TEXT NOT NULL DEFAULT 'L0',
  composite_score REAL NOT NULL DEFAULT 0,
  grade TEXT NOT NULL DEFAULT 'C',
  score_protocol REAL NOT NULL DEFAULT 0,
  score_utility REAL NOT NULL DEFAULT 0,
  score_latency REAL NOT NULL DEFAULT 0,
  score_reliability REAL NOT NULL DEFAULT 0,
  score_security REAL NOT NULL DEFAULT 0,
  score_payment REAL NOT NULL DEFAULT 0,
  p50_ms INTEGER NOT NULL DEFAULT 0,
  p95_ms INTEGER NOT NULL DEFAULT 0,
  uptime_30d REAL NOT NULL DEFAULT 0,
  supports_streaming INTEGER NOT NULL DEFAULT 0,
  supports_push INTEGER NOT NULL DEFAULT 0,
  supports_extended_card INTEGER NOT NULL DEFAULT 0,
  supports_x402 INTEGER NOT NULL DEFAULT 0,
  supports_ap2 INTEGER NOT NULL DEFAULT 0,
  price_per_task_usd REAL,
  pricing_model TEXT NOT NULL DEFAULT 'free',
  auth_schemes_json TEXT NOT NULL DEFAULT '[]',
  skills_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  summary_en TEXT NOT NULL,
  agent_card_json TEXT,
  status TEXT NOT NULL DEFAULT 'published',
  last_probed_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_agents_category ON agents(category);
CREATE INDEX IF NOT EXISTS idx_agents_score ON agents(composite_score DESC);
CREATE INDEX IF NOT EXISTS idx_agents_status ON agents(status);

CREATE TABLE IF NOT EXISTS probe_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_slug TEXT NOT NULL,
  card_url TEXT NOT NULL,
  http_status INTEGER NOT NULL,
  ttfb_ms INTEGER NOT NULL,
  protocol_score REAL NOT NULL,
  payment_score REAL NOT NULL,
  checks_json TEXT NOT NULL,
  tls_valid INTEGER NOT NULL DEFAULT 1,
  probed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_probe_runs_slug_time ON probe_runs(agent_slug, probed_at DESC);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  card_url TEXT NOT NULL,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  category TEXT NOT NULL,
  pricing_model TEXT NOT NULL DEFAULT 'free',
  auth_summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  submitter_email TEXT,
  submitter_type TEXT NOT NULL DEFAULT 'human',
  allow_cron_probe INTEGER NOT NULL DEFAULT 1,
  accept_attribution_license INTEGER NOT NULL DEFAULT 1,
  precheck_score REAL NOT NULL DEFAULT 0,
  precheck_grade TEXT NOT NULL DEFAULT 'C',
  precheck_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending_review',
  reviewer_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_receipts (
  receipt_id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  scheme TEXT NOT NULL,
  network TEXT NOT NULL,
  asset TEXT NOT NULL,
  amount_atomic TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  payer TEXT NOT NULL,
  mandate_id TEXT,
  tx_hash TEXT,
  mode TEXT NOT NULL DEFAULT 'sandbox',
  attribution_ack TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_created ON payment_receipts(created_at DESC);

CREATE TABLE IF NOT EXISTS attribution_acks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  ack_header TEXT NOT NULL,
  purpose TEXT NOT NULL,
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_attribution_acks_created ON attribution_acks(created_at DESC);
