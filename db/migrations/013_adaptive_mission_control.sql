ALTER TABLE mission_tasks ADD COLUMN IF NOT EXISTS revision_count INTEGER NOT NULL DEFAULT 0 CHECK (revision_count >= 0);
CREATE INDEX IF NOT EXISTS mission_tasks_revision_idx ON mission_tasks(mission_id, revision_count);
