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

ALTER TABLE hum_event ADD COLUMN caused_by_rule uuid;
ALTER TABLE hum_event ALTER COLUMN caused_by_rule SET DEFAULT hum_caused_by_rule();

-- As in 0185, and each unbroken run of writes with one cause is its own event,
-- so a rule's change is never part of anyone else's. The cause comes from the
-- audit entry: this runs at commit, when the setting may be another rule's.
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
               AND a.caused_by_rule IS NOT DISTINCT FROM NEW.caused_by_rule
        FROM audit_entry a
        WHERE a.table_name = NEW.table_name AND a.record_id = NEW.record_id AND a.id < NEW.id
        ORDER BY a.id DESC LIMIT 1) THEN
      RETURN NULL;
    END IF;
    SELECT a.id, a.after_value INTO last_id, last_value FROM audit_entry a
    WHERE a.table_name = NEW.table_name AND a.record_id = NEW.record_id AND a.id >= NEW.id
      AND NOT EXISTS (
        SELECT 1 FROM audit_entry b
        WHERE b.table_name = NEW.table_name AND b.record_id = NEW.record_id
          AND b.id > NEW.id AND b.id <= a.id
          AND b.caused_by_rule IS DISTINCT FROM NEW.caused_by_rule)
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

CREATE TABLE automation_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- Its place in the site's list from 1: rules run in this order.
  position integer NOT NULL CHECK (position > 0),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 100
  ),
  -- These three have the shapes in packages/session/src/automation-rules.ts,
  -- which reads them back.
  event text NOT NULL,
  conditions jsonb NOT NULL CHECK (jsonb_typeof(conditions) = 'array'),
  actions jsonb NOT NULL CHECK (jsonb_typeof(actions) = 'array'),
  author_id uuid NOT NULL REFERENCES person (id),
  -- 'new' was never switched on. 'paused' is a person's pause.
  state text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'on', 'paused', 'paused_by_hum')),
  hum_reason text CHECK (hum_reason IN ('too_many_runs', 'author_gone')),
  state_at timestamptz,
  state_by uuid REFERENCES person (id),
  -- New each time it is switched on or resumed. The rule runs only for events
  -- that hold it in hum_event.rules_on.
  switch_id uuid,
  -- The sync_epoch the state was set under. Any other one reads as off since a
  -- restore, so a restore writes it as it was and never as the new install's.
  install_id uuid NOT NULL,
  -- The key of the preview it was last switched on with.
  previewed text,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT automation_rule_state_at CHECK ((state = 'new') = (state_at IS NULL)),
  CONSTRAINT automation_rule_state_by
    CHECK ((state IN ('on', 'paused')) = (state_by IS NOT NULL)),
  CONSTRAINT automation_rule_hum_reason
    CHECK ((state = 'paused_by_hum') = (hum_reason IS NOT NULL)),
  CONSTRAINT automation_rule_on
    CHECK (state <> 'on' OR num_nonnulls(switch_id, previewed) = 2),
  -- Checked at commit, so a reorder can pass through a shared place.
  CONSTRAINT automation_rule_position_once
    EXCLUDE USING btree (site_id WITH =, position WITH =)
    WHERE (deleted_at IS NULL) DEFERRABLE INITIALLY DEFERRED
);

CREATE FUNCTION hum_automation_rule_site() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.site_id <> OLD.site_id THEN
    RAISE EXCEPTION 'automation_rule_site_fixed';
  END IF;
  IF EXISTS (SELECT 1 FROM person p JOIN site s ON s.id = NEW.site_id
             WHERE p.id = NEW.author_id AND p.organisation_id <> s.organisation_id) THEN
    RAISE EXCEPTION 'automation_rule_author_other_organisation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_automation_rule_site BEFORE INSERT OR UPDATE ON automation_rule
  FOR EACH ROW EXECUTE FUNCTION hum_automation_rule_site();

SELECT hum_attach_record_table('automation_rule');

-- What an event could see when it was written, so a rule's page and the engine
-- judge it alike however late, and by no clock. `rules_on` holds the switch_id
-- of each rule that was on for it. `facts` is what a condition or an example
-- reads (`RuleFacts` in apps/server/src/automation-match.ts): the record as
-- the event's own audit entry has it, its asset, and where it is with every
-- location above. Null: from before this file, or not about a change to one of
-- these records.
ALTER TABLE hum_event
  ADD COLUMN rules_on uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN facts jsonb;

-- One statement, so one snapshot: with its own changes, it sees what every
-- other transaction has committed by now. For a record's event that is at commit.
CREATE FUNCTION hum_event_seen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT ARRAY(SELECT r.switch_id FROM automation_rule r
               WHERE r.site_id = NEW.site_id AND r.event = NEW.kind
                 AND r.state = 'on' AND r.deleted_at IS NULL),
    (SELECT jsonb_build_object(
       'record', (SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(own.after_value) f
                  WHERE f.key IN ('work_type', 'sub_type_id', 'priority', 'urgency', 'crew_id',
                    'scheduled_shift_id', 'created_by', 'code', 'title', 'name', 'asset_id')),
       'asset', machine.value - 'location_id',
       'places', (WITH RECURSIVE up(id) AS (
           SELECT CASE own.table_name WHEN 'location' THEN own.record_id
             ELSE coalesce(machine.value ->> 'location_id',
                           own.after_value ->> 'location_id')::uuid END
           UNION
           SELECT CASE l.id WHEN own.record_id THEN (own.after_value ->> 'parent_id')::uuid
             ELSE l.parent_id END
           FROM up JOIN location l ON l.id = up.id)
         SELECT jsonb_agg(up.id) FILTER (WHERE up.id IS NOT NULL) FROM up))
     FROM audit_entry own
     LEFT JOIN asset ON own.table_name <> 'asset'
       AND asset.id = (own.after_value ->> 'asset_id')::uuid
     CROSS JOIN LATERAL (SELECT CASE
       WHEN own.table_name = 'asset' THEN (
         SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(own.after_value) f
         WHERE f.key IN ('id', 'asset_type_id', 'criticality', 'location_id'))
       WHEN asset.id IS NOT NULL THEN jsonb_build_object(
         'id', asset.id, 'asset_type_id', asset.asset_type_id,
         'criticality', asset.criticality, 'location_id', asset.location_id)
       END AS value) machine
     WHERE own.id = (NEW.changes -> 0 ->> 'audit_entry_id')::bigint
       AND own.table_name = NEW.record_table AND own.record_id = NEW.record_id)
  INTO NEW.rules_on, NEW.facts;
  RETURN NEW;
END;
$$;
-- A rule's own change starts no rule, whatever its kind (rule 6).
CREATE TRIGGER hum_event_seen BEFORE INSERT ON hum_event
  FOR EACH ROW WHEN (NEW.caused_by_rule IS NULL
    AND NEW.record_table IN ('work_order', 'asset', 'location', 'pm'))
  EXECUTE FUNCTION hum_event_seen();
