CREATE TABLE IF NOT EXISTS mission_debates (
  id UUID PRIMARY KEY,
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  participants JSONB NOT NULL DEFAULT '[]'::jsonb,
  proposals JSONB NOT NULL DEFAULT '[]'::jsonb,
  critiques JSONB NOT NULL DEFAULT '[]'::jsonb,
  decision TEXT NOT NULL,
  confidence INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  dissent JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mission_debates_mission_created_idx ON mission_debates(mission_id, created_at DESC);
