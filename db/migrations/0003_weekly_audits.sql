-- A2ABench D1 Schema Migration 0003
-- Adds automated weekly full-catalog connectivity, reliability & schema-drift audits
-- for humans and autonomous AI routers (`0 2 * * 1` weekly Cloudflare Cron + manual/CI sweeps).

CREATE TABLE IF NOT EXISTS weekly_audits (
  audit_id TEXT PRIMARY KEY,
  week_label TEXT NOT NULL,
  trigger_source TEXT NOT NULL DEFAULT 'cron_weekly',
  total_agents INTEGER NOT NULL DEFAULT 0,
  online_executable_count INTEGER NOT NULL DEFAULT 0,
  auth_gated_count INTEGER NOT NULL DEFAULT 0,
  x402_gated_count INTEGER NOT NULL DEFAULT 0,
  card_only_count INTEGER NOT NULL DEFAULT 0,
  unreachable_count INTEGER NOT NULL DEFAULT 0,
  schema_drift_count INTEGER NOT NULL DEFAULT 0,
  avg_p50_ms INTEGER NOT NULL DEFAULT 0,
  avg_p95_ms INTEGER NOT NULL DEFAULT 0,
  avg_reliability_pct REAL NOT NULL DEFAULT 0,
  summary_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  next_scheduled_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_weekly_audits_completed ON weekly_audits(completed_at DESC);
CREATE INDEX IF NOT EXISTS idx_weekly_audits_week ON weekly_audits(week_label DESC);

CREATE TABLE IF NOT EXISTS weekly_audit_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  audit_id TEXT NOT NULL,
  agent_slug TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  provider TEXT NOT NULL,
  category TEXT NOT NULL,
  card_url TEXT NOT NULL,
  rpc_endpoint_url TEXT NOT NULL DEFAULT '',
  connectivity_status TEXT NOT NULL DEFAULT 'unreachable',
  card_http_status INTEGER NOT NULL DEFAULT 0,
  rpc_http_status INTEGER NOT NULL DEFAULT 0,
  tls_valid INTEGER NOT NULL DEFAULT 1,
  protocol_version TEXT NOT NULL DEFAULT 'unknown',
  protocol_binding TEXT NOT NULL DEFAULT 'UNKNOWN',
  overall_score REAL NOT NULL DEFAULT 0,
  grade TEXT NOT NULL DEFAULT 'F',
  p50_ms INTEGER NOT NULL DEFAULT 0,
  p95_ms INTEGER NOT NULL DEFAULT 0,
  jitter_ms INTEGER NOT NULL DEFAULT 0,
  sse_ttft_ms INTEGER,
  success_rate_pct REAL NOT NULL DEFAULT 0,
  card_sha256 TEXT NOT NULL DEFAULT '',
  schema_drift INTEGER NOT NULL DEFAULT 0,
  run_id TEXT,
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_weekly_audit_items_audit ON weekly_audit_items(audit_id, overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_weekly_audit_items_slug ON weekly_audit_items(agent_slug, checked_at DESC);
