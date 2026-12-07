-- Metadata sits beside the unchanged English / Admin text. Older clients
-- and a rolled-back application can still read the exact original values.
ALTER TABLE site_hold_reasons ADD COLUMN name_keys jsonb NOT NULL DEFAULT '{}';
ALTER TABLE site_closeout_setting ADD COLUMN name_keys jsonb NOT NULL DEFAULT '{}';
ALTER TABLE work_order_hold ADD COLUMN reason_message_key text;
ALTER TABLE work_order_closeout ADD COLUMN pick_message_keys jsonb NOT NULL DEFAULT '{}';

-- Frozen identities and names shipped before this migration. Compare the
-- site's stable key, list and work type; never identify an entry by text alone.
CREATE FUNCTION hum_starter_messages()
RETURNS TABLE (kind text, field text, entry text, original text, message text)
LANGUAGE sql IMMUTABLE AS $$
  SELECT types.kind, s.field, s.entry, s.original, s.message FROM (VALUES
    ('failure', 'problem', 'not_running', 'Not running', 'session.close-out.FAILURE.problem'),
    ('failure', 'problem', 'leaking', 'Leaking', 'session.close-out.FAILURE.problem.2'),
    ('failure', 'problem', 'noise', 'Noise or vibration', 'session.close-out.FAILURE.problem.3'),
    ('failure', 'problem', 'overheating', 'Overheating', 'session.close-out.FAILURE.problem.4'),
    ('failure', 'problem', 'electrical', 'Electrical fault', 'session.close-out.FAILURE.problem.5'),
    ('failure', 'problem', 'broken', 'Worn or broken part', 'session.close-out.FAILURE.problem.6'),
    ('failure', 'cause', 'past_life', 'Past service life', 'session.close-out.FAILURE.cause'),
    ('failure', 'cause', 'wear', 'Wear', 'session.close-out.FAILURE.cause.2'),
    ('failure', 'cause', 'lubrication', 'Lubrication', 'session.close-out.FAILURE.cause.3'),
    ('failure', 'cause', 'contamination', 'Contamination or dirt', 'session.close-out.FAILURE.cause.4'),
    ('failure', 'cause', 'misalignment', 'Misalignment', 'session.close-out.FAILURE.cause.5'),
    ('failure', 'cause', 'operation', 'Operator error', 'session.close-out.FAILURE.cause.6'),
    ('failure', 'cause', 'design', 'Design or installation', 'session.close-out.FAILURE.cause.7'),
    ('failure', 'remedy', 'replaced', 'Replaced part', 'session.close-out.FAILURE.remedy'),
    ('failure', 'remedy', 'repaired', 'Repaired', 'session.close-out.FAILURE.remedy.2'),
    ('failure', 'remedy', 'adjusted', 'Adjusted or aligned', 'session.close-out.FAILURE.remedy.3'),
    ('failure', 'remedy', 'tightened', 'Tightened', 'session.close-out.FAILURE.remedy.4'),
    ('failure', 'remedy', 'cleaned', 'Cleaned', 'session.close-out.FAILURE.remedy.5'),
    ('failure', 'remedy', 'lubricated', 'Lubricated', 'session.close-out.FAILURE.remedy.6'),
    ('failure', 'remedy', 'reset', 'Reset', 'session.close-out.FAILURE.remedy.7'),
    ('routine', 'problem', 'worn', 'Found worn', 'session.close-out.ROUTINE.problem'),
    ('routine', 'problem', 'leaking', 'Found leaking', 'session.close-out.ROUTINE.problem.2'),
    ('routine', 'problem', 'loose', 'Found loose', 'session.close-out.ROUTINE.problem.3'),
    ('routine', 'problem', 'out_of_limits', 'Out of limits', 'session.close-out.ROUTINE.problem.4'),
    ('routine', 'cause', 'wear', 'Normal wear', 'session.close-out.ROUTINE.cause'),
    ('routine', 'cause', 'lubrication', 'Lack of lubrication', 'session.close-out.ROUTINE.cause.2'),
    ('routine', 'cause', 'contamination', 'Contamination', 'session.close-out.ROUTINE.cause.3'),
    ('routine', 'remedy', 'replaced', 'Replaced part', 'session.close-out.ROUTINE.remedy'),
    ('routine', 'remedy', 'adjusted', 'Adjusted', 'session.close-out.ROUTINE.remedy.2'),
    ('routine', 'remedy', 'cleaned', 'Cleaned', 'session.close-out.ROUTINE.remedy.3'),
    ('routine', 'remedy', 'lubricated', 'Lubricated', 'session.close-out.ROUTINE.remedy.4'),
    ('routine', 'remedy', 'follow_up', 'Raised a follow-up', 'session.close-out.ROUTINE.remedy.5'),
    ('improvement', 'problem', 'slow', 'Slow or wasteful', 'session.close-out.DEFAULT_PICK_LISTS.improvement.problem'),
    ('improvement', 'problem', 'access', 'Hard to reach', 'session.close-out.DEFAULT_PICK_LISTS.improvement.problem.2'),
    ('improvement', 'problem', 'repeat', 'Repeat failure', 'session.close-out.DEFAULT_PICK_LISTS.improvement.problem.3'),
    ('improvement', 'cause', 'design', 'Design', 'session.close-out.DEFAULT_PICK_LISTS.improvement.cause'),
    ('improvement', 'cause', 'layout', 'Layout', 'session.close-out.DEFAULT_PICK_LISTS.improvement.cause.2'),
    ('improvement', 'cause', 'wear', 'Wear', 'session.close-out.DEFAULT_PICK_LISTS.improvement.cause.3'),
    ('improvement', 'remedy', 'modified', 'Modified', 'session.close-out.DEFAULT_PICK_LISTS.improvement.remedy'),
    ('improvement', 'remedy', 'upgraded', 'Replaced with a better part', 'session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.2'),
    ('improvement', 'remedy', 'added', 'Added a part', 'session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.3'),
    ('hold', 'hold', 'parts', 'Waiting for parts', 'session.work-order-time.DEFAULT_HOLD_REASONS'),
    ('hold', 'hold', 'machine_access', 'Machine access', 'session.work-order-time.DEFAULT_HOLD_REASONS.2'),
    ('hold', 'hold', 'vendor', 'Vendor', 'session.work-order-time.DEFAULT_HOLD_REASONS.3'),
    ('hold', 'hold', 'approval', 'Approval', 'session.work-order-time.DEFAULT_HOLD_REASONS.4'),
    ('hold', 'hold', 'information', 'Information', 'session.work-order-time.DEFAULT_HOLD_REASONS.5')
  ) s(family,field,entry,original,message)
  JOIN (VALUES ('hold','hold'), ('breakdown','failure'), ('corrective','failure'),
    ('safety','failure'), ('preventive','routine'), ('inspection','routine'),
    ('improvement','improvement')) types(kind,family) USING (family)
$$;

CREATE FUNCTION hum_starter_name_keys(holds boolean, settings jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(CASE WHEN holds THEN entry ELSE
    kind || '.' || field || '.' || entry END, message), '{}')
  FROM hum_starter_messages() s WHERE (kind = 'hold') = holds
    AND (settings IS NULL OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN holds THEN settings
        ELSE settings -> kind -> field END) v
      WHERE v->>'key' = entry AND v->>'name' = original))
$$;

-- A starter name belongs to the Admin from its first rename, including when
-- renamed back to its original spelling. Only retain surviving keys.
CREATE FUNCTION hum_keep_name_keys(candidates jsonb, previous jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(key,value), '{}')
  FROM jsonb_each(candidates) WHERE previous ? key
$$;

CREATE FUNCTION hum_set_starter_keys() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  holds boolean := TG_TABLE_NAME = 'site_hold_reasons';
  names jsonb := to_jsonb(NEW) -> CASE WHEN holds THEN 'reasons' ELSE 'lists' END;
  keys jsonb := hum_starter_name_keys(holds, names);
  edited jsonb := nullif(current_setting('hum.edited_starter_names',true),'')::jsonb;
BEGIN
  NEW.name_keys := CASE WHEN TG_OP = 'INSERT' THEN keys
    ELSE hum_keep_name_keys(keys, OLD.name_keys) END;
  IF edited IS NOT NULL THEN
    NEW.name_keys := NEW.name_keys - ARRAY(SELECT jsonb_array_elements_text(edited));
    PERFORM set_config('hum.edited_starter_names','',true);
  END IF;
  RETURN NEW;
END;
$$;

-- Replay the recorded setting versions in order. A history without its
-- creation cannot prove which names were still the defaults.
CREATE FUNCTION hum_historical_name_keys(
  holds boolean, site uuid, at_time timestamptz, through_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
  setting_table text := CASE WHEN holds THEN 'site_hold_reasons' ELSE 'site_closeout_setting' END;
  col text := CASE WHEN holds THEN 'reasons' ELSE 'lists' END;
  keys jsonb := hum_starter_name_keys(holds, NULL);
  revision record;
  expected_version integer := 1;
BEGIN
  FOR revision IN SELECT action, after_value FROM audit_entry
    WHERE table_name = setting_table AND site_id = site AND created_at <= at_time
      AND (through_id IS NULL OR id <= through_id)
    ORDER BY id LOOP
    IF (expected_version = 1 AND revision.action <> 'create')
       OR (revision.after_value->>'version')::integer IS DISTINCT FROM expected_version
      THEN RETURN '{}'; END IF;
    expected_version := expected_version + 1;
    keys := hum_keep_name_keys(keys, hum_starter_name_keys(holds, revision.after_value -> col));
  END LOOP;
  IF expected_version = 1 AND (
    (holds AND EXISTS (SELECT 1 FROM site_hold_reasons WHERE site_id = site AND created_at <= at_time))
    OR (NOT holds AND EXISTS (SELECT 1 FROM site_closeout_setting WHERE site_id = site AND created_at <= at_time))
  ) THEN RETURN '{}'; END IF;
  RETURN keys;
END;
$$;

-- Preserve record versions, field versions and attribution on metadata-only
-- changes; the sync view epoch refreshes cached rows after the upgrade.
SELECT set_config('hum.actor', 'system:migration', true);
ALTER TABLE site_hold_reasons DISABLE TRIGGER hum_record_stamp;
ALTER TABLE site_hold_reasons DISABLE TRIGGER hum_record_audit;
UPDATE site_hold_reasons s SET name_keys = hum_keep_name_keys(
  hum_starter_name_keys(true, s.reasons), hum_historical_name_keys(true, s.site_id, 'infinity'));
ALTER TABLE site_hold_reasons ENABLE TRIGGER hum_record_stamp;
ALTER TABLE site_hold_reasons ENABLE TRIGGER hum_record_audit;
ALTER TABLE site_closeout_setting DISABLE TRIGGER hum_record_stamp;
ALTER TABLE site_closeout_setting DISABLE TRIGGER hum_record_audit;
UPDATE site_closeout_setting s SET name_keys = hum_keep_name_keys(
  hum_starter_name_keys(false, s.lists), hum_historical_name_keys(false, s.site_id, 'infinity'));

ALTER TABLE site_closeout_setting ENABLE TRIGGER hum_record_stamp;
ALTER TABLE site_closeout_setting ENABLE TRIGGER hum_record_audit;
CREATE TRIGGER hum_b_starter_keys BEFORE INSERT OR UPDATE ON site_hold_reasons
  FOR EACH ROW EXECUTE FUNCTION hum_set_starter_keys();
CREATE TRIGGER hum_b_starter_keys BEFORE INSERT OR UPDATE ON site_closeout_setting
  FOR EACH ROW EXECUTE FUNCTION hum_set_starter_keys();

CREATE FUNCTION hum_hold_snapshot_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT coalesce((SELECT name_keys FROM site_hold_reasons WHERE site_id = NEW.site_id),
      hum_starter_name_keys(true,NULL)) ->> NEW.reason_key INTO NEW.reason_message_key;
  ELSE
    NEW.reason_message_key := OLD.reason_message_key;
  END IF;
  RETURN NEW;
END;
$$;
ALTER TABLE work_order_hold DISABLE TRIGGER hum_record_stamp;
ALTER TABLE work_order_hold DISABLE TRIGGER hum_record_audit;
UPDATE work_order_hold h SET reason_message_key = s.message
FROM hum_starter_messages() s WHERE s.kind = 'hold' AND s.entry = h.reason_key
  AND h.reason = s.original AND hum_historical_name_keys(true,h.site_id,h.created_at) ? s.entry;
ALTER TABLE work_order_hold ENABLE TRIGGER hum_record_stamp;
ALTER TABLE work_order_hold ENABLE TRIGGER hum_record_audit;
CREATE TRIGGER hum_b_hold_snapshot_key BEFORE INSERT OR UPDATE ON work_order_hold
  FOR EACH ROW EXECUTE FUNCTION hum_hold_snapshot_key();

-- 'held' events snapshot the hold that was inserted in their transaction.
ALTER TABLE work_order_event DISABLE TRIGGER hum_add_only_no_change;
UPDATE work_order_event e SET reason_message_key = h.reason_message_key
FROM work_order_hold h JOIN audit_entry a ON a.record_id = h.id
  AND a.table_name = 'work_order_hold' AND a.action = 'create'
WHERE e.kind = 'held' AND e.work_order_id = h.work_order_id AND e.sync_txid = a.sync_txid
  AND e.reason = h.reason AND h.reason_message_key IS NOT NULL
  AND 1 = (SELECT count(*) FROM audit_entry h2 WHERE h2.table_name = 'work_order_hold'
    AND h2.action = 'create' AND h2.sync_txid = e.sync_txid
    AND h2.after_value->>'work_order_id' = e.work_order_id::text);
ALTER TABLE work_order_event ENABLE TRIGGER hum_add_only_no_change;

CREATE FUNCTION hum_held_event_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT h.reason_message_key INTO NEW.reason_message_key FROM work_order_hold h
  WHERE h.work_order_id = NEW.work_order_id AND h.end_kind IS NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_held_event_key BEFORE INSERT ON work_order_event
  FOR EACH ROW WHEN (NEW.kind = 'held') EXECUTE FUNCTION hum_held_event_key();

-- Snapshot each changed pick independently. A later Admin rename or work
-- type change cannot rewrite a previously selected reason. Other is free text.
CREATE FUNCTION hum_pick_key(keys jsonb, kind text, field text, pick jsonb)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT s.message FROM hum_starter_messages() s WHERE s.kind = $2 AND s.field = $3
    AND s.entry = pick->>'key' AND s.original = pick->>'text'
    AND keys ->> (s.kind || '.' || s.field || '.' || s.entry) = s.message
$$;
CREATE FUNCTION hum_closeout_snapshot_keys() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kind text;
  keys jsonb;
  picks jsonb := to_jsonb(NEW);
  field text;
  message text;
BEGIN
  SELECT w.work_type, coalesce(s.name_keys, hum_starter_name_keys(false,NULL))
    INTO kind, keys FROM work_order w LEFT JOIN site_closeout_setting s ON s.site_id = w.site_id
    WHERE w.id = NEW.id;
  NEW.pick_message_keys := CASE WHEN TG_OP = 'INSERT' THEN '{}' ELSE OLD.pick_message_keys END;
  FOREACH field IN ARRAY ARRAY['problem','cause','remedy'] LOOP
    IF TG_OP = 'INSERT' OR picks -> field IS DISTINCT FROM to_jsonb(OLD) -> field THEN
      message := hum_pick_key(keys, kind, field, picks -> field);
      NEW.pick_message_keys := NEW.pick_message_keys - field;
      IF message IS NOT NULL THEN
        NEW.pick_message_keys := NEW.pick_message_keys || jsonb_build_object(field, message);
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

-- The last audit change to this specific pick gives its capture time, even
-- when the work order type or site list changed later. Keep locked rows'
-- confirmations and attribution intact during this metadata-only backfill.
ALTER TABLE work_order_closeout DISABLE TRIGGER hum_record_stamp;
ALTER TABLE work_order_closeout DISABLE TRIGGER hum_record_audit;
ALTER TABLE work_order_closeout DISABLE TRIGGER hum_a_work_order_closeout_rules;
WITH picks AS (
  SELECT c.id, f.field, hum_pick_key(hum_historical_name_keys(false,c.site_id,a.created_at),
    w.after_value->>'work_type', f.field, a.after_value->f.field) AS message
  FROM work_order_closeout c CROSS JOIN (VALUES ('problem'),('cause'),('remedy')) f(field)
  JOIN LATERAL (SELECT a.after_value,a.created_at,a.id FROM audit_entry a
    WHERE a.record_id = c.id AND a.table_name = 'work_order_closeout'
      AND a.after_value->f.field IS DISTINCT FROM a.before_value->f.field
    ORDER BY a.id DESC LIMIT 1) a ON a.after_value->f.field = to_jsonb(c)->f.field
  JOIN LATERAL (SELECT w.after_value FROM audit_entry w WHERE w.record_id = c.id
    AND w.table_name = 'work_order' AND w.id < a.id ORDER BY w.id DESC LIMIT 1) w ON true
), snapshots AS (SELECT id,jsonb_object_agg(field,message) AS keys FROM picks
  WHERE message IS NOT NULL GROUP BY id)
UPDATE work_order_closeout c SET pick_message_keys = s.keys FROM snapshots s WHERE c.id = s.id;
ALTER TABLE work_order_closeout ENABLE TRIGGER hum_a_work_order_closeout_rules;
ALTER TABLE work_order_closeout ENABLE TRIGGER hum_record_stamp;
ALTER TABLE work_order_closeout ENABLE TRIGGER hum_record_audit;
CREATE TRIGGER hum_b_closeout_snapshot_keys BEFORE INSERT OR UPDATE ON work_order_closeout
  FOR EACH ROW EXECUTE FUNCTION hum_closeout_snapshot_keys();
