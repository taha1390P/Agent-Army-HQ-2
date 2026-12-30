CREATE TABLE IF NOT EXISTS security_audit_events (
 id UUID PRIMARY KEY,
 actor_role TEXT NOT NULL CHECK(actor_role IN ('admin','read_only','agent','anonymous')),
 actor_id TEXT NOT NULL,
 method TEXT NOT NULL,
 path TEXT NOT NULL,
 status_code INTEGER NOT NULL,
 ip TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_audit_created_idx ON security_audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS security_audit_actor_idx ON security_audit_events(actor_role,actor_id,created_at DESC);
