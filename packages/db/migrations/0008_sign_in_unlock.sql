ALTER TABLE login
  ADD COLUMN failures_cleared_at timestamptz,
  ADD COLUMN failures_cleared_reason text
    CHECK (failures_cleared_reason IN ('unlock', 'new_password')),
  ADD CONSTRAINT login_failures_cleared_together
    CHECK ((failures_cleared_at IS NULL) = (failures_cleared_reason IS NULL));

ALTER TABLE sign_in_failure
  ADD COLUMN starts_lock boolean NOT NULL DEFAULT false;
