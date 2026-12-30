-- The lease is cleared on expiry. Keep the last automatic preflight separately
-- so a missing answer cannot be mistaken for a call that never went out.
ALTER TABLE webhook_delivery ADD COLUMN dispatch_started_at timestamptz;
