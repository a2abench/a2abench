-- A2ABench D1 Schema Migration 0002
-- Adds persistent live 6-stage A2A benchmark runs (Performance, Usage, Functionality)
-- and stateful A2A task storage for A2ABench's own A2A v1.0 JSON-RPC/SSE server.

CREATE TABLE IF NOT EXISTS benchmark_runs (
  run_id TEXT PRIMARY KEY,
  agent_slug TEXT,
  target_url TEXT NOT NULL,
  resolved_card_url TEXT NOT NULL,
  rpc_endpoint_url TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'edge_live',
  prompt_used TEXT NOT NULL,
  overall_score REAL NOT NULL DEFAULT 0,
  grade TEXT NOT NULL DEFAULT 'F',
  score_protocol REAL NOT NULL DEFAULT 0,
  score_functionality REAL NOT NULL DEFAULT 0,
  score_performance REAL NOT NULL DEFAULT 0,
  score_usage REAL NOT NULL DEFAULT 0,
  score_security REAL NOT NULL DEFAULT 0,
  score_payment REAL NOT NULL DEFAULT 0,
  discovery_ttfb_ms INTEGER NOT NULL DEFAULT 0,
  rpc_p50_ms INTEGER NOT NULL DEFAULT 0,
  rpc_p95_ms INTEGER NOT NULL DEFAULT 0,
  rpc_p99_ms INTEGER NOT NULL DEFAULT 0,
  jitter_ms INTEGER NOT NULL DEFAULT 0,
  sse_ttft_ms INTEGER,
  success_rate_pct REAL NOT NULL DEFAULT 0,
  functional_passed INTEGER NOT NULL DEFAULT 0,
  streaming_passed INTEGER NOT NULL DEFAULT 0,
  cors_supported INTEGER NOT NULL DEFAULT 0,
  x402_detected INTEGER NOT NULL DEFAULT 0,
  auth_challenge_valid INTEGER NOT NULL DEFAULT 0,
  report_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_benchmark_runs_slug_time ON benchmark_runs(agent_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_benchmark_runs_created ON benchmark_runs(created_at DESC);

CREATE TABLE IF NOT EXISTS a2a_tasks (
  task_id TEXT PRIMARY KEY,
  context_id TEXT NOT NULL,
  method TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'completed',
  task_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_a2a_tasks_created ON a2a_tasks(created_at DESC);
