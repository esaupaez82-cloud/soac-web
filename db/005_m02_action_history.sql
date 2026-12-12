BEGIN;
ALTER TABLE soac_m02.audit_events
  ADD COLUMN IF NOT EXISTS previous_next_action text,
  ADD COLUMN IF NOT EXISTS new_next_action text;
COMMIT;
