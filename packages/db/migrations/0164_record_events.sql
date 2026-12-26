-- The events of work orders, assets, locations and PMs (#1463; Event rules 2
-- to 6). They come from the audit trail, so every write raises them, whoever
-- or whatever made it. Their names are in NOTIFICATION_EVENTS (@hum/session).

-- A quiet change is audited and raises no event (Event rules 5). The server
-- sets `hum.quiet` for the rest of a transaction, never from what a client
-- sends. Unlike `hum.source`, a step Hum takes as itself inside an import
-- leaves it on.
CREATE FUNCTION hum_is_quiet() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('hum.quiet', true) = 'true', false)
      OR coalesce(current_setting('hum.source', true) = 'import', false)
$$;

-- Runs at commit, so a record's writes in one transaction make one created or
-- changed event, from the first values to the last, under who wrote first.
-- Each status move is its own event. None of these kinds has an inbox, so each
-- is written as dispatched: a large change never holds up a notification.
CREATE FUNCTION hum_record_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  event_kind text := NEW.table_name || CASE
    WHEN NEW.action = 'create' THEN '_created'
    WHEN NEW.table_name = 'work_order' THEN '_status_moved'
    ELSE '_changed' END;
  -- Hum's own workings of a PM's schedule, not details of the PM.
  inner_columns text[] := CASE WHEN NEW.table_name = 'pm' THEN
    ARRAY['schedule', 'next_check_on', 'meter_adjustment', 'last_completed_at', 'cycle_index']
    ELSE '{}' END;
  last_id bigint := NEW.id;
  last_value jsonb := NEW.after_value;
  changed jsonb;
BEGIN
  IF event_kind <> 'work_order_status_moved' THEN
    IF (SELECT a.sync_txid FROM audit_entry a
        WHERE a.table_name = NEW.table_name AND a.record_id = NEW.record_id AND a.id < NEW.id
        ORDER BY a.id DESC LIMIT 1) = NEW.sync_txid THEN
      RETURN NULL;
    END IF;
    SELECT a.id, a.after_value INTO last_id, last_value FROM audit_entry a
    WHERE a.table_name = NEW.table_name AND a.record_id = NEW.record_id
    ORDER BY a.id DESC LIMIT 1;
  END IF;
  -- A later move in the same transaction tells of the later status.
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

CREATE CONSTRAINT TRIGGER hum_record_event AFTER INSERT ON audit_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NOT hum_is_quiet() AND (
    NEW.table_name IN ('asset', 'location', 'pm')
    OR (NEW.table_name = 'work_order'
        AND NEW.before_value -> 'status' IS DISTINCT FROM NEW.after_value -> 'status')))
  EXECUTE FUNCTION hum_record_event();
