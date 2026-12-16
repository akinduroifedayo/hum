ALTER TABLE push_wake
  ADD COLUMN next_attempt_at timestamptz,
  ADD COLUMN attempt_count integer CHECK (attempt_count >= 0);

-- Old wakes remain history. Only wakes created in the durable queue can retry.
CREATE UNIQUE INDEX push_wake_once_per_device
  ON push_wake (notification_id, push_device_id) WHERE attempt_count IS NOT NULL;
CREATE INDEX push_wake_due ON push_wake (next_attempt_at, id)
  WHERE next_attempt_at IS NOT NULL;
