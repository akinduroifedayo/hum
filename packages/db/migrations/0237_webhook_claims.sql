-- Before 0235 a claim could outlive a POST with no try written down.
-- Keep that possibility, not a guessed dispatch time. An expired claim
-- is just as inconclusive as a live one. Never revive or release either.
ALTER TABLE webhook_delivery
  ADD COLUMN claimed_at_upgrade boolean,
  ADD COLUMN unconfirmed_before_resend boolean;

UPDATE webhook_delivery SET claimed_at_upgrade = true
  WHERE event_id IS NOT NULL AND claim IS NOT NULL AND attempts = 0
    AND dispatch_started_at IS NULL;

-- A manual try can replace the stopped state before the next correction pass.
CREATE INDEX webhook_delivery_unconfirmed_resend ON webhook_delivery (id)
  WHERE unconfirmed_before_resend;
