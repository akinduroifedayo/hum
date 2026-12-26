-- `meter_reading_confirmed` (#1502; Event rules 2, Automation rule 2): once for
-- each reading that counts, with what an automation rule's conditions read.

-- Whoever writes the event, the reading and its decisions settle whether it
-- stands, since both are only ever added. A reading counts by one thing: it was
-- saved unflagged, released unflagged, or a person confirmed it or recorded a
-- rollover or replacement for it. A second one means the event was already
-- given. A held or void reading gives none. The row lock makes two decisions
-- follow each other, so the second sees the first.
--
-- `rules_on` and `facts` are as in 0189. An event from before this file keeps
-- none, so it runs no rule and its preview is unknown.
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

  SELECT CASE WHEN NEW.caused_by_rule IS NULL THEN
      ARRAY(SELECT rule.switch_id FROM automation_rule rule
            WHERE rule.site_id = NEW.site_id AND rule.event = NEW.kind
              AND rule.state = 'on' AND rule.deleted_at IS NULL)
      ELSE '{}' END,
    jsonb_build_object(
      'record', jsonb_build_object('code', a.code, 'name', m.name, 'created_by', r.created_by,
        'meter_id', m.id, 'meter_kind', m.kind, 'value', r.value, 'unit', m.unit),
      'asset', jsonb_build_object('id', a.id, 'asset_type_id', a.asset_type_id,
        'criticality', a.criticality),
      'places', (WITH RECURSIVE up(id) AS (
          SELECT a.location_id
          UNION
          SELECT l.parent_id FROM up JOIN location l ON l.id = up.id)
        SELECT jsonb_agg(up.id) FILTER (WHERE up.id IS NOT NULL) FROM up))
    INTO NEW.rules_on, NEW.facts
  FROM meter_reading r
  JOIN meter m ON m.id = r.meter_id
  JOIN asset a ON a.id = m.asset_id
  WHERE r.id = NEW.record_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_reading_confirmed BEFORE INSERT ON hum_event
  FOR EACH ROW WHEN (NEW.kind = 'meter_reading_confirmed')
  EXECUTE FUNCTION hum_reading_confirmed();

-- A held reading that gave no event when it was saved, so its acceptance gives
-- the first, and a refusal gives none. The code before this file announced a
-- held reading as it was saved and never sets this. So the default is right for
-- every row it left, for one a server still running that code adds later, and
-- for one from an older archive, long after the event itself has gone.
ALTER TABLE meter_reading
  ADD COLUMN unannounced boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT meter_reading_unannounced CHECK (held OR NOT unannounced);

-- What a rule did about one work order, for that work order's page.
CREATE INDEX automation_rule_run_did ON automation_rule_run USING gin (did jsonb_path_ops);
