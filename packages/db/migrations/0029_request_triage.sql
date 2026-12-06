-- Triage (#168, WO rules 3, 6 and 21, role row "Triage requests and pick
-- their urgency"). A Planner approves a waiting request into a new work
-- order, merges it into an open one, or rejects it with a reason the
-- requester sees. The request is decided once: the first decision to reach
-- Hum stands, and a later one is refused `request_decided`, which a phone
-- keeps as Needs review with who decided.
--
-- Who decided, in which role, and when are stamped from the actor here,
-- never taken from the writer.

ALTER TABLE request
  ADD COLUMN decided_by text,
  ADD COLUMN decided_by_name text,
  ADD COLUMN decided_role text,
  ADD CONSTRAINT request_decider CHECK (
    (state = 'sent') = (decided_by IS NULL AND decided_by_name IS NULL)
  );

CREATE INDEX request_work_order_idx ON request (work_order_id)
  WHERE work_order_id IS NOT NULL;

-- As 0026_requests, plus the decision rules:
-- - `request_decided`: it is no longer Sent (someone decided first).
-- - `request_decider`: only a person decides, never a requester or Hum.
-- - `request_reason_required`: a rejection carries its reason.
-- - `request_work_order_missing`: the work order isn't live at its site.
-- - `request_work_order_not_new`: approving names a work order made in the
--   same transaction, still Approved, on the request's asset (or its place
--   when it has none), that no other request was approved into.
-- - `request_work_order_locked`: merging into a Closed or Cancelled one.
CREATE OR REPLACE FUNCTION hum_request_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  thing asset%ROWTYPE;
  place location%ROWTYPE;
  orders work_order%ROWTYPE;
  signed_in_only boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'sent' THEN
      RAISE EXCEPTION 'request_start_state';
    END IF;
    NEW.decided_by := NULL;
    NEW.decided_by_name := NULL;
    NEW.decided_role := NULL;
    IF actor LIKE 'request:%' THEN
      IF actor <> 'request:' || NEW.id THEN
        RAISE EXCEPTION 'request_actor';
      END IF;
      SELECT request_sign_in_required INTO signed_in_only FROM site WHERE id = NEW.site_id;
      IF signed_in_only THEN
        RAISE EXCEPTION 'request_sign_in_required';
      END IF;
    END IF;
    IF NEW.asset_id IS NOT NULL THEN
      SELECT * INTO thing FROM asset WHERE id = NEW.asset_id FOR SHARE;
      IF NOT FOUND OR thing.deleted_at IS NOT NULL OR thing.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'request_place_missing';
      END IF;
      IF thing.requests_paused THEN
        RAISE EXCEPTION 'request_paused';
      END IF;
      NEW.location_id := thing.location_id;
    END IF;
    SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
    IF NOT FOUND OR place.deleted_at IS NOT NULL OR place.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'request_place_missing';
    END IF;
    IF NEW.asset_id IS NULL AND place.requests_paused THEN
      RAISE EXCEPTION 'request_paused';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.site_id, NEW.asset_id, NEW.location_id, NEW.description, NEW.token_hash,
      NEW.device_hash, NEW.ip_hash, NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.site_id, OLD.asset_id, OLD.location_id, OLD.description, OLD.token_hash,
      OLD.device_hash, OLD.ip_hash, OLD.deleted_at) THEN
    RAISE EXCEPTION 'request_fixed';
  END IF;
  IF (NEW.state, NEW.work_order_id, NEW.reject_reason)
     IS DISTINCT FROM (OLD.state, OLD.work_order_id, OLD.reject_reason) THEN
    IF OLD.state <> 'sent' THEN
      RAISE EXCEPTION 'request_decided';
    END IF;
    IF NEW.state = 'sent' THEN
      RAISE EXCEPTION 'request_fixed';
    END IF;
    IF actor = '' OR actor LIKE 'request:%' OR actor LIKE 'system:%' THEN
      RAISE EXCEPTION 'request_decider';
    END IF;
    IF NEW.state = 'rejected' THEN
      IF NEW.reject_reason IS NULL THEN
        RAISE EXCEPTION 'request_reason_required';
      END IF;
    ELSE
      SELECT * INTO orders FROM work_order WHERE id = NEW.work_order_id FOR SHARE;
      IF NOT FOUND OR orders.deleted_at IS NOT NULL OR orders.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'request_work_order_missing';
      END IF;
      IF NEW.state = 'approved' THEN
        IF orders.sync_txid <> pg_current_xact_id() OR orders.status <> 'approved'
           OR (NEW.asset_id IS NOT NULL AND orders.asset_id IS DISTINCT FROM NEW.asset_id)
           OR (NEW.asset_id IS NULL
               AND (orders.asset_id IS NOT NULL OR orders.location_id <> NEW.location_id))
           OR EXISTS (SELECT 1 FROM request r
                      WHERE r.work_order_id = NEW.work_order_id AND r.state = 'approved'
                        AND r.id <> NEW.id) THEN
          RAISE EXCEPTION 'request_work_order_not_new';
        END IF;
      ELSIF orders.status IN ('closed', 'cancelled') THEN
        RAISE EXCEPTION 'request_work_order_locked';
      END IF;
    END IF;
    NEW.decided_at := clock_timestamp();
    NEW.decided_by := actor;
    NEW.decided_by_name := hum_actor_name(actor);
    NEW.decided_role := nullif(current_setting('hum.actor_role', true), '');
  ELSIF (NEW.decided_at, NEW.decided_by, NEW.decided_by_name, NEW.decided_role)
        IS DISTINCT FROM
        (OLD.decided_at, OLD.decided_by, OLD.decided_by_name, OLD.decided_role) THEN
    RAISE EXCEPTION 'request_fixed';
  END IF;
  RETURN NEW;
END;
$$;
