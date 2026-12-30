CREATE TABLE IF NOT EXISTS quality_reviews (
  id UUID PRIMARY KEY,
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES mission_tasks(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
  verdict TEXT NOT NULL CHECK(verdict IN ('pass','revise','fail')),
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quality_reviews_mission_created_idx ON quality_reviews(mission_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quality_reviews_agent_created_idx ON quality_reviews(agent_id, created_at DESC);
