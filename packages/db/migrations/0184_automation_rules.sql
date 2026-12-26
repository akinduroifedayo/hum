-- Automation rules (#1494; Automation rules 1 to 8, Event rules 1, Import rule 31).

-- The automation rule behind a change. The server sets `hum.caused_by_rule`
-- with the source 'automation_rule'. Unlike `hum.source`, a step Hum takes as
-- itself inside the rule's leaves it on. Null: no rule caused it, which is true
-- of every row from before this file.
CREATE FUNCTION hum_caused_by_rule() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('hum.caused_by_rule', true), '')::uuid
$$;
ALTER TABLE audit_entry ADD COLUMN caused_by_rule uuid;
ALTER TABLE audit_entry ALTER COLUMN caused_by_rule SET DEFAULT hum_caused_by_rule();

-- `began_at` is when the transaction that made the change began. A rule starts
-- only from events whose change began after it was switched on. Null: from
-- before this file, so before any rule.
ALTER TABLE hum_event
  ADD COLUMN caused_by_rule uuid,
  ADD COLUMN began_at timestamptz;
ALTER TABLE hum_event
  ALTER COLUMN caused_by_rule SET DEFAULT hum_caused_by_rule(),
  ALTER COLUMN began_at SET DEFAULT now();

-- As in 0164, and the cause comes from the audit entry: this runs at commit,
-- when the setting may already be another rule's.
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
    IF (SELECT a.sync_txid FROM audit_entry a
        WHERE a.table_name = NEW.table_name AND a.record_id = NEW.record_id AND a.id < NEW.id
        ORDER BY a.id DESC LIMIT 1) = NEW.sync_txid THEN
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
                         created_at, dispatched_at, caused_by_rule, changes)
  VALUES (NEW.organisation_id, NEW.site_id, event_kind, NEW.table_name, NEW.record_id,
          NEW.created_by, (SELECT p.id FROM person p WHERE p.id::text = NEW.created_by),
          NEW.actor_role, NEW.source, coalesce(NEW.made_offline, false), NEW.made_at,
          NEW.created_at, NEW.created_at, NEW.caused_by_rule,
          jsonb_build_array(jsonb_build_object(
            'table', NEW.table_name, 'record_id', NEW.record_id, 'audit_entry_id', last_id,
            'site_id', NEW.site_id, 'fields', changed)));
  RETURN NULL;
END;
$$;
