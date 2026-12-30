CREATE TABLE IF NOT EXISTS tool_approvals (
 id UUID PRIMARY KEY, tool_id TEXT NOT NULL, requested_by_agent_id TEXT NOT NULL,
 title TEXT NOT NULL, payload_summary TEXT NOT NULL,
 risk TEXT NOT NULL CHECK(risk IN ('low','medium','high','critical')),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','expired')),
 decision_note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tool_approvals_status_created_idx ON tool_approvals(status,created_at DESC);
