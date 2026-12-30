CREATE TABLE IF NOT EXISTS mission_resource_usage (
 id UUID PRIMARY KEY,
 mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
 task_id TEXT NOT NULL,
 agent_id TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('openai-compatible','mock')),
 model TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('running','completed','failed')),
 prompt_tokens INTEGER,
 completion_tokens INTEGER,
 total_tokens INTEGER,
 estimated_tokens INTEGER NOT NULL CHECK(estimated_tokens>=0),
 latency_ms INTEGER,
 cost_usd NUMERIC(14,8),
 error TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS mission_resource_usage_mission_idx ON mission_resource_usage(mission_id,created_at DESC);
CREATE INDEX IF NOT EXISTS mission_resource_usage_agent_idx ON mission_resource_usage(agent_id,created_at DESC);
