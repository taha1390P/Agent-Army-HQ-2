ALTER TABLE mission_tasks ADD COLUMN IF NOT EXISTS task_brief TEXT;
ALTER TABLE mission_tasks ADD COLUMN IF NOT EXISTS acceptance_criteria JSONB NOT NULL DEFAULT '[]'::jsonb;
