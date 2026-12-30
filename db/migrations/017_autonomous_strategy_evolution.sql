CREATE TABLE IF NOT EXISTS strategy_evolution_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 policy TEXT NOT NULL CHECK(policy IN ('recommend_only','guarded_auto')),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO strategy_evolution_settings(id,policy) VALUES(1,'recommend_only') ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS strategy_evolution_proposals (
 id UUID PRIMARY KEY,
 experiment_id UUID NOT NULL UNIQUE REFERENCES strategy_experiments(id) ON DELETE CASCADE,
 strategy_version_id UUID NOT NULL REFERENCES strategy_versions(id) ON DELETE RESTRICT,
 recommended_key TEXT NOT NULL CHECK(recommended_key IN ('balanced','quality_first','coverage_first','availability_first')),
 previous_strategy_version_id UUID REFERENCES strategy_versions(id) ON DELETE SET NULL,
 status TEXT NOT NULL CHECK(status IN ('recommended','auto_activated','activated','rejected')),
 reason TEXT NOT NULL,
 evidence JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS strategy_evolution_proposals_status_idx ON strategy_evolution_proposals(status,created_at DESC);
