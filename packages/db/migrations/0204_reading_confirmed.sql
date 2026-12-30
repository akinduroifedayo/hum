-- `meter_reading_confirmed` (#1502; Event rules 2, Automation rule 2): once for
-- each reading that counts, with the value an automation rule's condition reads.

-- Whoever writes the event, the reading and its decisions settle whether it
-- stands, since both are only ever added. A reading counts by one thing: it was
-- saved unflagged, released unflagged, or a person confirmed it or recorded a
-- rollover or replacement for it. A second one means the event was already
-- given. A held or void reading gives none. The row lock makes two decisions
-- follow each other, so the second sees the first.
--
-- `hum_event_seen` keeps the rules that are on and the facts of any event, and
-- fires first, by its name. This adds the reading's value and its meter as they
-- are then. An event from before this file has no value, so whether it matches
-- a reading's limit is unknown.
CREATE FUNCTION hum_reading_confirmed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  first_time boolean;
BEGIN
  PERFORM 1 FROM meter_reading WHERE id = NEW.record_id FOR NO KEY UPDATE;
  SELECT (NOT r.held AND r.flag IS NULL)::int + d.confirming = 1
         AND NOT d.void AND (d.released OR NOT r.held)
    INTO first_time
  FROM meter_reading r CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE kind IN ('confirm', 'rollover', 'replacement')
             OR (kind = 'release' AND flag IS NULL)) AS confirming,
           coalesce(bool_or(kind = 'void'), false) AS void,
           coalesce(bool_or(kind = 'release'), false) AS released
    FROM meter_decision
    WHERE site_id = r.site_id AND meter_id = r.meter_id AND reading_id = r.id) d
  WHERE r.id = NEW.record_id;
  IF first_time IS NOT TRUE THEN
    RETURN NULL;
  END IF;

  SELECT NEW.facts || jsonb_build_object('record',
      (NEW.facts -> 'record') || jsonb_build_object('name', m.name, 'meter_id', m.id,
        'meter_kind', m.kind, 'value', r.value, 'unit', m.unit))
    INTO NEW.facts
  FROM meter_reading r JOIN meter m ON m.id = r.meter_id
  WHERE r.id = NEW.record_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_reading_confirmed BEFORE INSERT ON hum_event
  FOR EACH ROW WHEN (NEW.kind = 'meter_reading_confirmed')
  EXECUTE FUNCTION hum_reading_confirmed();

-- What a rule did about one work order, for that work order's page.
CREATE INDEX automation_rule_run_did ON automation_rule_run USING gin (did jsonb_path_ops);
