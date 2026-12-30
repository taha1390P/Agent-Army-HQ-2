CREATE TABLE IF NOT EXISTS mission_events (
  id UUID PRIMARY KEY,
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('mission.created','mission.started','task.started','task.completed','task.failed','mission.completed','mission.failed')),
  message TEXT NOT NULL,
  agent_id TEXT,
  task_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mission_events_mission_created_idx ON mission_events(mission_id, created_at);
