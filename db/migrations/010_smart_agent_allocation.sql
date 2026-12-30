ALTER TABLE mission_tasks ADD COLUMN IF NOT EXISTS assignment_score INTEGER;
ALTER TABLE mission_tasks ADD COLUMN IF NOT EXISTS assignment_reason TEXT;
CREATE INDEX IF NOT EXISTS mission_tasks_agent_status_idx ON mission_tasks(agent_id,status);
