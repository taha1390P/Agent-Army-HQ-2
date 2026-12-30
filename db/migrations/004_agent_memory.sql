CREATE TABLE IF NOT EXISTS agent_memories (
  id UUID PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('agent','shared')),
  scope_id TEXT NOT NULL,
  memory_key TEXT NOT NULL,
  content TEXT NOT NULL,
  importance INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(scope, scope_id, memory_key)
);
CREATE INDEX IF NOT EXISTS agent_memories_lookup_idx ON agent_memories(scope, scope_id, importance DESC, updated_at DESC);
