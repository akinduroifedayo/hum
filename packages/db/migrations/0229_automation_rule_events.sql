-- What starts a rule reaches every event a rule can start from (#1494, Event
-- rules 1 and 2): also one whose change is on another record of its work order
-- or PM, such as an approval or a comment, and a confirmed meter reading.

-- As in 0189, except where `own` comes from. An event that doesn't lead with
-- its record's own audit entry reads the record's latest one: an approval's
-- event lists only the approval. A meter reading has its asset's code and name,
-- who took it, and that asset and its places.
CREATE OR REPLACE FUNCTION hum_event_seen() RETURNS trigger LANGUAGE plpgsql AS $$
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
     FROM (
       SELECT a.table_name, a.record_id, a.after_value
       FROM audit_entry a
       WHERE a.id = coalesce(
         (SELECT led.id FROM audit_entry led
          WHERE led.id = (NEW.changes -> 0 ->> 'audit_entry_id')::bigint
            AND led.table_name = NEW.record_table AND led.record_id = NEW.record_id),
         (SELECT latest.id FROM audit_entry latest
          WHERE latest.table_name = NEW.record_table AND latest.record_id = NEW.record_id
          ORDER BY latest.id DESC LIMIT 1))
         AND NEW.record_table <> 'meter_reading'
       UNION ALL
       SELECT 'meter_reading', r.id, jsonb_build_object(
         'asset_id', a.id, 'code', a.code, 'name', a.name, 'created_by', r.created_by)
       FROM meter_reading r JOIN meter m ON m.id = r.meter_id JOIN asset a ON a.id = m.asset_id
       WHERE NEW.record_table = 'meter_reading' AND r.id = NEW.record_id) own
     LEFT JOIN asset ON own.table_name <> 'asset'
       AND asset.id = (own.after_value ->> 'asset_id')::uuid
     CROSS JOIN LATERAL (SELECT CASE
       WHEN own.table_name = 'asset' THEN (
         SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(own.after_value) f
         WHERE f.key IN ('id', 'asset_type_id', 'criticality', 'location_id'))
       WHEN asset.id IS NOT NULL THEN jsonb_build_object(
         'id', asset.id, 'asset_type_id', asset.asset_type_id,
         'criticality', asset.criticality, 'location_id', asset.location_id)
       END AS value) machine)
  INTO NEW.rules_on, NEW.facts;
  RETURN NEW;
END;
$$;

-- Only a confirmed reading starts a rule: one that is flagged, held or void
-- never does (Automation rule 3).
DROP TRIGGER hum_event_seen ON hum_event;
CREATE TRIGGER hum_event_seen BEFORE INSERT ON hum_event
  FOR EACH ROW WHEN (NEW.caused_by_rule IS NULL
    AND (NEW.record_table IN ('work_order', 'asset', 'location', 'pm')
      OR NEW.kind = 'meter_reading_confirmed'))
  EXECUTE FUNCTION hum_event_seen();
