ALTER TABLE tool_approvals DROP CONSTRAINT IF EXISTS tool_approvals_status_check;
ALTER TABLE tool_approvals ADD CONSTRAINT tool_approvals_status_check
  CHECK(status IN ('pending','approved','rejected','expired','executed'));
