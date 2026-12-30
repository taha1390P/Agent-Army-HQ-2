CREATE TABLE IF NOT EXISTS missions (
  id UUID PRIMARY KEY,
  objective TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','completed','failed')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  summary TEXT,
  error TEXT,
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('live','mock','not_configured'))
);
CREATE TABLE IF NOT EXISTS mission_tasks (
  id UUID PRIMARY KEY,
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','completed','failed')),
  output TEXT,
  error TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS mission_tasks_mission_idx ON mission_tasks(mission_id);
CREATE INDEX IF NOT EXISTS missions_created_at_idx ON missions(created_at DESC);
CREATE TABLE IF NOT EXISTS agent_runtime (
  agent_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('idle','working','disabled')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
