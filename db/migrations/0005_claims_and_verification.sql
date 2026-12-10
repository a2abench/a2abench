-- Migration 0005: Official Agent Ownership Claims (Domain Email / DNS TXT / .well-known)
-- & Organization Real-Name Verification (Zero raw ID/passport storage, GDPR-clean).

CREATE TABLE IF NOT EXISTS agent_claims (
  id TEXT PRIMARY KEY,
  agent_slug TEXT NOT NULL,
  user_id TEXT NOT NULL,
  target_domain TEXT NOT NULL,
  method TEXT NOT NULL,
  challenge_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  evidence_json TEXT NOT NULL DEFAULT '{}',
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (agent_slug, user_id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_claims_slug_status ON agent_claims (agent_slug, status);
CREATE INDEX IF NOT EXISTS idx_claims_user ON agent_claims (user_id);

CREATE TABLE IF NOT EXISTS org_verifications (
  id TEXT PRIMARY KEY,
  agent_slug TEXT NOT NULL,
  claim_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  legal_entity_name TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  registration_id TEXT NOT NULL DEFAULT '',
  official_website TEXT NOT NULL,
  legal_notice_url TEXT NOT NULL DEFAULT '',
  kyc_provider TEXT NOT NULL DEFAULT 'domain_legal_check',
  kyc_reference_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review',
  evidence_json TEXT NOT NULL DEFAULT '{}',
  reviewer_note TEXT NOT NULL DEFAULT '',
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (claim_id) REFERENCES agent_claims (id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_verify_slug_status ON org_verifications (agent_slug, status);
CREATE INDEX IF NOT EXISTS idx_org_verify_user ON org_verifications (user_id);
CREATE INDEX IF NOT EXISTS idx_org_verify_status_created ON org_verifications (status, created_at DESC);
