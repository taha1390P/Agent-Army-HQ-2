CREATE TABLE IF NOT EXISTS strategy_versions (
 id UUID PRIMARY KEY,
 strategy_key TEXT NOT NULL CHECK(strategy_key IN ('balanced','quality_first','coverage_first','availability_first')),
 name TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version > 0),
 status TEXT NOT NULL CHECK(status IN ('draft','active','archived')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 activated_at TIMESTAMPTZ,
 UNIQUE(strategy_key,version)
);
CREATE UNIQUE INDEX IF NOT EXISTS strategy_versions_one_active_idx ON strategy_versions((status)) WHERE status='active';
ALTER TABLE missions ADD COLUMN IF NOT EXISTS strategy_version_id UUID REFERENCES strategy_versions(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS strategy_runs (
 id UUID PRIMARY KEY,
 mission_id UUID NOT NULL UNIQUE REFERENCES missions(id) ON DELETE CASCADE,
 strategy_version_id UUID NOT NULL REFERENCES strategy_versions(id) ON DELETE RESTRICT,
 status TEXT NOT NULL CHECK(status IN ('completed','failed')),
 duration_ms BIGINT NOT NULL CHECK(duration_ms >= 0),
 completed_tasks INTEGER NOT NULL CHECK(completed_tasks >= 0),
 failed_tasks INTEGER NOT NULL CHECK(failed_tasks >= 0),
 average_structural_quality INTEGER CHECK(average_structural_quality BETWEEN 0 AND 100),
 output_characters INTEGER NOT NULL CHECK(output_characters >= 0),
 estimated_tokens INTEGER NOT NULL CHECK(estimated_tokens >= 0),
 actual_cost_usd NUMERIC(12,6),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS strategy_runs_version_created_idx ON strategy_runs(strategy_version_id,created_at DESC);
INSERT INTO strategy_versions(id,strategy_key,name,version,status,activated_at)
VALUES('00000000-0000-4000-8000-000000000001','balanced','Default balanced',1,'active',now())
ON CONFLICT(strategy_key,version) DO NOTHING;
