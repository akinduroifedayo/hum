-- A transaction ID belongs to one PostgreSQL cluster, so after a restore new
-- writes can be given an ID that restored rows already carry (#1487). Two rows
-- with one sync_txid come from one transaction only when no restore lies
-- between them. A new sync identity marks a restore: this keeps the last
-- sync_seq given out before each, and a restore must bring the earlier ones.
CREATE TABLE sync_era (
  last_seq bigint PRIMARY KEY CHECK (last_seq > 0)
);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON sync_era
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON sync_era
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
INSERT INTO sync_era SELECT base_seq FROM sync_epoch WHERE base_seq > 0;

CREATE FUNCTION hum_sync_era_end() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO sync_era VALUES (NEW.base_seq) ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
-- After the row is written, so with the base_seq hum_sync_epoch_base gave it.
CREATE TRIGGER hum_sync_era_end AFTER UPDATE OF id ON sync_epoch
  FOR EACH ROW WHEN (NEW.id IS DISTINCT FROM OLD.id AND NEW.base_seq > 0)
  EXECUTE FUNCTION hum_sync_era_end();
-- Also when a loader has turned ordinary triggers off for its session.
ALTER TABLE sync_epoch ENABLE ALWAYS TRIGGER hum_sync_era_end;

-- The era a row was written in, from its sync_seq. Rows of one transaction
-- share both this and sync_txid.
CREATE FUNCTION hum_sync_era(seq bigint) RETURNS bigint
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT coalesce(max(last_seq), 0) FROM sync_era WHERE last_seq < seq
$$;

-- The rest asks whether the current transaction wrote a row. Its rows are all
-- in the latest era, after sync_epoch.base_seq. Each function is otherwise as
-- it was.
CREATE OR REPLACE FUNCTION hum_record_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  event_kind text := NEW.table_name || CASE
    WHEN NEW.action = 'create' THEN '_created'
    WHEN NEW.table_name = 'work_order' THEN '_status_moved'
    ELSE '_changed' END;
  inner_columns text[] := CASE WHEN NEW.table_name = 'pm' THEN
    ARRAY['schedule', 'next_check_on', 'meter_adjustment', 'last_completed_at', 'cycle_index']
    ELSE '{}' END;
  last_id bigint := NEW.id;
  last_value jsonb := NEW.after_value;
  changed jsonb;
BEGIN
  IF event_kind <> 'work_order_status_moved' THEN
    IF (SELECT a.sync_txid = NEW.sync_txid AND a.sync_seq > (SELECT base_seq FROM sync_epoch)
        FROM audit_entry a
        WHERE a.table_name = NEW.table_name AND a.record_id = NEW.record_id AND a.id < NEW.id
        ORDER BY a.id DESC LIMIT 1) THEN
      RETURN NULL;
    END IF;
    SELECT a.id, a.after_value INTO last_id, last_value FROM audit_entry a
    WHERE a.table_name = NEW.table_name AND a.record_id = NEW.record_id
    ORDER BY a.id DESC LIMIT 1;
  END IF;
  IF event_kind = 'work_order_created' THEN
    last_value := last_value || jsonb_build_object('status', NEW.after_value -> 'status');
  END IF;

  SELECT jsonb_object_agg(k, jsonb_build_object('before', NEW.before_value -> k, 'after', v))
    INTO changed
  FROM jsonb_each(last_value) AS f(k, v)
  WHERE k <> 'id'
    AND k <> ALL (hum_system_columns() || hum_redacted_columns(NEW.table_name) || inner_columns)
    AND coalesce(NEW.before_value -> k, 'null') <> v;
  IF changed IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id, actor,
                         actor_person_id, actor_role, source, made_offline, made_at,
                         created_at, dispatched_at, changes)
  VALUES (NEW.organisation_id, NEW.site_id, event_kind, NEW.table_name, NEW.record_id,
          NEW.created_by, (SELECT p.id FROM person p WHERE p.id::text = NEW.created_by),
          NEW.actor_role, NEW.source, coalesce(NEW.made_offline, false), NEW.made_at,
          NEW.created_at, NEW.created_at,
          jsonb_build_array(jsonb_build_object(
            'table', NEW.table_name, 'record_id', NEW.record_id, 'audit_entry_id', last_id,
            'site_id', NEW.site_id, 'fields', changed)));
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION hum_work_order_time_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  h work_order_hold%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'work_order_time_kept';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.hold_id IS NOT NULL THEN
    SELECT * INTO h FROM work_order_hold WHERE id = NEW.hold_id;
    IF NOT FOUND OR h.work_order_id <> NEW.work_order_id THEN
      RAISE EXCEPTION 'work_order_time_invalid';
    END IF;
  END IF;
  IF w.status IN ('closed', 'cancelled') AND NOT EXISTS (
    SELECT 1 FROM sync_conflict c
    WHERE c.route = 'review_queue' AND c.table_name = 'work_order_time'
      AND c.client_person_id = NEW.person_id::text
      AND c.id::text = nullif(current_setting('hum.review_accept', true), '')
      AND (c.status = 'open' OR c.resolution = 'accepted')
      AND (c.record_id = NEW.id OR (
        NEW.kind = 'stop' AND h.end_kind IS DISTINCT FROM 'undone'
        AND NEW.ended_at = h.started_at AND EXISTS (
          SELECT 1 FROM work_order_time t
          WHERE t.id = c.record_id AND t.kind = 'start'
            AND t.work_order_id = NEW.work_order_id AND t.person_id = NEW.person_id
            AND t.sync_txid = pg_current_xact_id()
            AND t.sync_seq > (SELECT base_seq FROM sync_epoch)
            AND t.started_at < h.started_at
        )
      ))
  ) THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF coalesce(NEW.ended_at, NEW.started_at) > clock_timestamp() + interval '5 minutes' THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.stop_reason = 'completed' AND w.status <> 'complete' THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.person_id::text <> actor
     AND NOT (NEW.kind = 'stop' AND NEW.hold_id IS NOT NULL AND h.created_by = actor)
     AND NOT (NEW.kind = 'stop' AND NEW.stop_reason = 'completed'
       AND EXISTS (
         SELECT 1 FROM work_order_event e
         WHERE e.work_order_id = NEW.work_order_id AND e.to_status = 'complete'
           AND e.created_by = actor AND e.sync_txid = pg_current_xact_id()
           AND e.sync_seq > (SELECT base_seq FROM sync_epoch)
       )
       AND EXISTS (
         SELECT 1 FROM work_order_time s
         WHERE s.work_order_id = NEW.work_order_id AND s.person_id = NEW.person_id
           AND s.kind = 'start' AND s.started_at <= NEW.ended_at
           AND NOT EXISTS (
             SELECT 1 FROM work_order_time t
             LEFT JOIN work_order_hold th ON th.id = t.hold_id
             WHERE t.work_order_id = s.work_order_id AND t.person_id = s.person_id
               AND t.kind = 'stop' AND t.ended_at <= NEW.ended_at
               AND (t.ended_at > s.started_at OR (
                 t.ended_at = s.started_at AND t.created_at > s.created_at
               ))
               AND th.end_kind IS DISTINCT FROM 'undone'
           )
       )) THEN
    RAISE EXCEPTION 'work_order_time_not_own';
  END IF;
  IF NEW.person_id::text = actor AND NOT hum_site_worker(NEW.site_id, actor)
     AND NOT (w.assignee_ids ? actor AND (
       hum_site_guest(NEW.site_id, actor)
       OR (hum_guest_on_work(NEW.site_id, actor)
           AND hum_accepting('work_order_time', NEW.id, actor)))) THEN
    RAISE EXCEPTION 'work_order_not_assigned';
  END IF;
  RETURN NEW;
END;
$$;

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

  IF NEW.description IS DISTINCT FROM OLD.description THEN
    IF OLD.state <> 'sent' OR NEW.state <> 'sent' THEN
      RAISE EXCEPTION 'request_decided';
    END IF;
    -- A person: the sender, through the sync authority, or whoever settles
    -- the sender's clash (Foundation rule 14). Never a link or Hum.
    IF actor = '' OR actor LIKE 'request:%' OR actor LIKE 'system:%' THEN
      RAISE EXCEPTION 'request_not_sender';
    END IF;
  END IF;
  IF (NEW.site_id, NEW.asset_id, NEW.location_id, NEW.token_hash,
      NEW.device_hash, NEW.ip_hash, NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.site_id, OLD.asset_id, OLD.location_id, OLD.token_hash,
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
        IF orders.sync_txid <> pg_current_xact_id()
           OR orders.sync_seq <= (SELECT base_seq FROM sync_epoch)
           OR orders.status <> 'approved'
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
