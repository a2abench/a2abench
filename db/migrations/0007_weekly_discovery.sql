-- A frozen roster per ISO week. NULL result_json means no check has taken place.
-- Each saved result contains all attempts, their times, outcomes and response digests.
CREATE TABLE IF NOT EXISTS weekly_discovery (
  week_label TEXT NOT NULL,
  protocol TEXT NOT NULL CHECK(protocol IN ('a2a','mcp')),
  slug TEXT NOT NULL,
  target TEXT,
  shard INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  result_json TEXT CHECK(result_json IS NULL OR json_valid(result_json)),
  score REAL CHECK(score IS NULL OR (score BETWEEN 0 AND 100 AND completed_at IS NOT NULL)),
  PRIMARY KEY (week_label, protocol, slug)
);
CREATE INDEX IF NOT EXISTS idx_discovery_shard ON weekly_discovery(week_label, shard);
CREATE INDEX IF NOT EXISTS idx_discovery_history ON weekly_discovery(protocol, slug, week_label DESC);
