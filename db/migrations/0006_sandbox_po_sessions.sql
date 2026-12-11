-- A2ABench D1 Schema Migration 0006
-- Isolated session-scoped order ledger for public HTTPS synthetic PO sandbox fixtures.
-- Completely isolated from historical v1.1 agents, benchmark_runs, and weekly_audits.

CREATE TABLE IF NOT EXISTS sandbox_po_sessions (
  session_id TEXT PRIMARY KEY,
  variant TEXT NOT NULL,
  orders_json TEXT NOT NULL,
  faults_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sandbox_po_sessions_updated ON sandbox_po_sessions(updated_at);
