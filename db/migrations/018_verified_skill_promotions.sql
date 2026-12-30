CREATE TABLE IF NOT EXISTS skill_promotions (
 id UUID PRIMARY KEY,
 agent_id TEXT NOT NULL,
 skill_id TEXT NOT NULL,
 skill_name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('proposed','active','rejected','rolled_back','superseded')),
 reason TEXT NOT NULL,
 evidence JSONB NOT NULL,
 previous_promotion_id UUID REFERENCES skill_promotions(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS skill_promotions_agent_skill_idx ON skill_promotions(agent_id,skill_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS skill_promotions_one_active_idx ON skill_promotions(agent_id,skill_id) WHERE status='active';
CREATE UNIQUE INDEX IF NOT EXISTS skill_promotions_one_pending_idx ON skill_promotions(agent_id,skill_id) WHERE status='proposed';
