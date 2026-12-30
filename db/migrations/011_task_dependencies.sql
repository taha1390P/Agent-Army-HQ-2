ALTER TABLE mission_tasks ADD COLUMN IF NOT EXISTS dependency_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS mission_tasks_dependency_ids_idx ON mission_tasks USING GIN (dependency_ids);
