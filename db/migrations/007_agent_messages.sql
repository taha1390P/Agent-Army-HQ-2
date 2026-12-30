CREATE TABLE IF NOT EXISTS agent_messages (
  id UUID PRIMARY KEY,
  mission_id UUID REFERENCES missions(id) ON DELETE SET NULL,
  sender_agent_id TEXT NOT NULL,
  recipient_agent_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('handoff','question','review','response','broadcast')),
  subject TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN ('sent','read','resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_messages_recipient_created_idx ON agent_messages(recipient_agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_messages_mission_created_idx ON agent_messages(mission_id, created_at DESC);
