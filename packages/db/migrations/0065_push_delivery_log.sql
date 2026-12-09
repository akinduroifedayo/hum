-- One attempt ID per relay fanout, shared by all of its device wakes.
-- Legacy wakes carry neither an attempt identity nor an observed reason.
ALTER TABLE push_wake
  ADD COLUMN attempt_id uuid,
  ADD COLUMN event_kind text,
  ADD COLUMN failure text CHECK (
    failure IS NULL OR (
      failure IN ('relay_unreachable', 'relay_rate_limited', 'invalid_device')
      AND outcome IS NOT DISTINCT FROM 'failed'
    )
  ),
  ADD COLUMN sealed_key_missing boolean CHECK (NOT sealed_key_missing OR NOT sealed);

CREATE INDEX notification_delivery_site ON notification (site_id, organisation_id)
  WHERE site_id IS NOT NULL;
