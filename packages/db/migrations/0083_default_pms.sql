-- Default PMs on asset types (#527). A type's list lives in its row, in saved
-- order, as its fields do. Each new asset gets its own switched-off copies,
-- made by apps/server/src/default-pm-copies.ts.
ALTER TABLE asset_type ADD COLUMN default_pms jsonb NOT NULL DEFAULT '[]';

-- { id, title, interval_days, lead_days, steps }: trimmed text, whole days,
-- the work order opening before the PM is due, titles unique in the type.
CREATE FUNCTION hum_default_pms_ok(pms jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  every numeric;
  opens numeric;
  ws text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
  IF jsonb_typeof(pms) IS DISTINCT FROM 'array' OR jsonb_array_length(pms) > 100 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(pms) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
          IS DISTINCT FROM ARRAY['id', 'interval_days', 'lead_days', 'steps', 'title']
       OR coalesce(item ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR jsonb_typeof(item -> 'title') IS DISTINCT FROM 'string'
       OR item ->> 'title' <> btrim(item ->> 'title', ws)
       OR length(item ->> 'title') NOT BETWEEN 1 AND 200
       OR jsonb_typeof(item -> 'interval_days') IS DISTINCT FROM 'number'
       OR jsonb_typeof(item -> 'lead_days') IS DISTINCT FROM 'number'
       OR jsonb_typeof(item -> 'steps') IS DISTINCT FROM 'array'
       OR jsonb_array_length(item -> 'steps') > 200 THEN
      RETURN false;
    END IF;
    every := (item ->> 'interval_days')::numeric;
    opens := (item ->> 'lead_days')::numeric;
    IF every <> trunc(every) OR every NOT BETWEEN 1 AND 36500
       OR opens <> trunc(opens) OR opens < 0 OR opens >= every
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(item -> 'steps') AS s
                  WHERE jsonb_typeof(s) IS DISTINCT FROM 'string'
                     OR s #>> '{}' <> btrim(s #>> '{}', ws)
                     OR length(s #>> '{}') NOT BETWEEN 1 AND 200) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN (SELECT count(*) = count(DISTINCT p ->> 'id')
             AND count(*) = count(DISTINCT lower(p ->> 'title'))
          FROM jsonb_array_elements(pms) AS p);
END;
$$;

-- As 0009, with the default PM shape and the list read-only on an archived type.
CREATE OR REPLACE FUNCTION hum_asset_type_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  old_field jsonb;
  new_field jsonb;
  old_option jsonb;
  new_option jsonb;
BEGIN
  IF EXISTS (
       SELECT 1 FROM jsonb_array_elements(NEW.fields) AS f
       WHERE jsonb_typeof(f) <> 'object'
          OR coalesce(f ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          OR coalesce(jsonb_typeof(f -> 'name'), '') <> 'string'
          OR coalesce(f ->> 'kind', '') NOT IN ('text', 'number', 'date', 'choice', 'boolean')
          OR coalesce(jsonb_typeof(f -> 'required'), '') <> 'boolean'
          OR coalesce(jsonb_typeof(f -> 'options'), '') <> 'array'
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(f -> 'options') AS o
                     WHERE coalesce(o ->> 'id', '') = ''
                        OR coalesce(jsonb_typeof(o -> 'label'), '') <> 'string'))
     OR (SELECT count(*) <> count(DISTINCT f ->> 'id')
         FROM jsonb_array_elements(NEW.fields) AS f)
     OR (SELECT count(*) <> count(DISTINCT o ->> 'id')
         FROM jsonb_array_elements(NEW.fields) AS f,
              jsonb_array_elements(f -> 'options') AS o) THEN
    RAISE EXCEPTION 'asset_type_fields_malformed';
  END IF;

  IF NOT hum_default_pms_ok(NEW.default_pms) THEN
    RAISE EXCEPTION 'asset_type_default_pms_malformed';
  END IF;

  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  IF NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
     OR NEW.starter_key IS DISTINCT FROM OLD.starter_key THEN
    RAISE EXCEPTION 'asset_type_fixed';
  END IF;

  -- Archived: read-only until it is brought back.
  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NOT NULL
     AND (NEW.name, NEW.drawing, NEW.defaults, NEW.fields, NEW.default_pms)
         IS DISTINCT FROM (OLD.name, OLD.drawing, OLD.defaults, OLD.fields, OLD.default_pms) THEN
    RAISE EXCEPTION 'asset_type_archived';
  END IF;

  -- Only a custom type with no assets (in any state, at any site) archives.
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    IF NEW.starter_key IS NOT NULL THEN
      RAISE EXCEPTION 'asset_type_starter';
    END IF;
    IF EXISTS (SELECT 1 FROM asset a WHERE a.asset_type_id = NEW.id) THEN
      RAISE EXCEPTION 'asset_type_in_use';
    END IF;
  END IF;

  FOR old_field IN SELECT f FROM jsonb_array_elements(OLD.fields) AS f LOOP
    new_field := NULL;
    SELECT f INTO new_field FROM jsonb_array_elements(NEW.fields) AS f
      WHERE f ->> 'id' = old_field ->> 'id';
    IF new_field IS NULL THEN
      RAISE EXCEPTION 'asset_type_field_dropped';
    END IF;
    -- A removed field stays exactly as it was removed.
    IF old_field ->> 'removedAt' IS NOT NULL THEN
      IF new_field <> old_field THEN
        RAISE EXCEPTION 'asset_type_field_dropped';
      END IF;
      CONTINUE;
    END IF;
    -- Any saved value locks the kind, false and 0 included.
    IF new_field ->> 'kind' <> old_field ->> 'kind'
       AND EXISTS (SELECT 1 FROM asset a WHERE a.asset_type_id = NEW.id
                   AND a.field_values ? (old_field ->> 'id')) THEN
      RAISE EXCEPTION 'asset_type_kind_locked';
    END IF;
    FOR old_option IN SELECT o FROM jsonb_array_elements(old_field -> 'options') AS o LOOP
      new_option := NULL;
      SELECT o INTO new_option FROM jsonb_array_elements(new_field -> 'options') AS o
        WHERE o ->> 'id' = old_option ->> 'id';
      IF new_option IS NULL
         OR (old_option ->> 'removedAt' IS NOT NULL AND new_option <> old_option) THEN
        RAISE EXCEPTION 'asset_type_field_dropped';
      END IF;
    END LOOP;
  END LOOP;

  RETURN NEW;
END;
$$;

-- The 58 starter default PMs, as specs/starter-asset-types.md has them
-- (checked by packages/db/test/default-pms.test.ts), without the spec's †
-- marks. The work order opens 3 days before a 30-day PM is due and 7 days
-- before a longer one.
CREATE FUNCTION hum_starter_default_pms()
RETURNS TABLE (key text, place integer, title text, interval_days integer,
               lead_days integer, steps text[])
LANGUAGE sql IMMUTABLE AS $$
  SELECT key, place, title, interval_days,
         CASE WHEN interval_days = 30 THEN 3 ELSE 7 END, steps
  FROM (VALUES
    ('01', 1, 'Motor inspection', 90, ARRAY['Check for unusual noise, heat and vibration', 'Check mounting bolts and the coupling or belt', 'Clean the cooling fins and fan cover']),
    ('01', 2, 'Motor yearly service', 365, ARRAY['Grease the bearings where they can be greased, as the maker specifies', 'Check the terminal box and connections are tight', 'Test insulation resistance and record it']),
    ('02', 1, 'Pump inspection', 30, ARRAY['Check the seal or packing for leaks', 'Check for unusual noise and vibration', 'Record suction and discharge pressure']),
    ('02', 2, 'Pump yearly service', 365, ARRAY['Check coupling alignment', 'Lubricate the bearings as the maker specifies', 'Check baseplate bolts and guards']),
    ('03', 1, 'Gearbox inspection', 90, ARRAY['Check the oil level and look for leaks', 'Check for unusual noise and heat', 'Clean the breather']),
    ('03', 2, 'Gearbox oil change', 365, ARRAY['Drain and refill with the oil grade on the asset', 'Look at the drained oil for metal', 'Check the shaft seals']),
    ('04', 1, 'Conveyor inspection', 30, ARRAY['Check belt tracking and tension', 'Check rollers and idlers turn freely', 'Test emergency stops and pull cords', 'Check guards are in place']),
    ('04', 2, 'Conveyor service', 180, ARRAY['Lubricate the bearings', 'Check the belt and its splice for wear', 'Check the drive chain or belt']),
    ('05', 1, 'Compressor inspection', 30, ARRAY['Check the oil level', 'Drain condensate', 'Check for air and oil leaks', 'Record discharge pressure and temperature']),
    ('05', 2, 'Compressor yearly service', 365, ARRAY['Change the oil and oil filter', 'Change the air filter and separator element', 'Test the safety valve', 'Check belts or coupling']),
    ('06', 1, 'Fan inspection', 90, ARRAY['Check for unusual noise and vibration', 'Check belt tension and wear', 'Clean the impeller and guards']),
    ('06', 2, 'Fan yearly service', 365, ARRAY['Lubricate the bearings', 'Check mounting bolts', 'Check flexible connections']),
    ('07', 1, 'Valve inspection', 180, ARRAY['Check the stem and body for leaks', 'Operate the valve through its travel where the process allows', 'Check the tag and position indicator']),
    ('08', 1, 'Actuator inspection', 180, ARRAY['Stroke the actuator through its travel where the process allows', 'Check it goes to its fail position', 'Check the supply for leaks', 'Check mounting and linkage']),
    ('09', 1, 'Heat exchanger inspection', 90, ARRAY['Check for leaks', 'Record inlet and outlet temperatures', 'Record pressure drop']),
    ('09', 2, 'Heat exchanger cleaning', 365, ARRAY['Clean the plates or tubes', 'Check gaskets', 'Pressure test after reassembly']),
    ('10', 1, 'Boiler monthly check', 30, ARRAY['Test the low-water cut-off', 'Check the gauge glass', 'Check the burner flame', 'Check for leaks']),
    ('10', 2, 'Boiler yearly inspection', 365, ARRAY['Inspection by a competent person', 'Test the safety valve', 'Service the burner and check combustion', 'Update Inspection due']),
    ('11', 1, 'Chiller inspection', 90, ARRAY['Record operating pressures and temperatures', 'Check the oil level', 'Check for leaks', 'Clean the condenser']),
    ('11', 2, 'Chiller yearly service', 365, ARRAY['Leak test the refrigerant circuit', 'Test controls and safety cut-outs', 'Check Glycol %']),
    ('12', 1, 'Cooling tower monthly check', 30, ARRAY['Check water treatment and basin cleanliness', 'Check drift eliminators', 'Check the fan and its drive']),
    ('12', 2, 'Cooling tower clean', 180, ARRAY['Clean and disinfect the basin and fill', 'Clean the spray nozzles', 'Check the fan gearbox or belt']),
    ('13', 1, 'Air handling unit inspection', 90, ARRAY['Check filters and replace if loaded', 'Check belts', 'Check the drain pan and condensate line']),
    ('13', 2, 'Air handling unit yearly service', 365, ARRAY['Clean the coils', 'Check dampers and their actuators', 'Lubricate the bearings']),
    ('14', 1, 'Tank yearly inspection', 365, ARRAY['Check the outside for corrosion and leaks', 'Check vents and relief devices', 'Check level instruments', 'Check ladders and guardrails']),
    ('15', 1, 'Piping yearly inspection', 365, ARRAY['Walk the line for leaks and corrosion', 'Check supports and hangers', 'Check insulation', 'Check labels and flow arrows']),
    ('16', 1, 'Filter check', 90, ARRAY['Record differential pressure', 'Replace the element if at or over Max differential', 'Check housing seals']),
    ('17', 1, 'Mixer inspection', 90, ARRAY['Check the seal for leaks', 'Check for unusual noise and vibration', 'Check the gearbox oil level']),
    ('17', 2, 'Mixer yearly service', 365, ARRAY['Check the impeller and shaft', 'Check bolts are tight', 'Lubricate the bearings']),
    ('18', 1, 'Electrical panel yearly inspection', 365, ARRAY['Thermal scan under load, by a qualified person', 'Clean and check connections are tight, by a qualified person with the panel made safe', 'Check door seals and labels, including the arc flash label']),
    ('19', 1, 'Transformer yearly inspection', 365, ARRAY['Check for leaks or dirt and clean', 'Check temperature and cooling', 'Thermal scan the connections, by a qualified person']),
    ('20', 1, 'Drive cooling check', 180, ARRAY['Clean or replace the cooling filters', 'Check the cooling fans run']),
    ('20', 2, 'Drive yearly check', 365, ARRAY['Check connections are tight, by a qualified person after stored energy has discharged', 'Read the fault log', 'Back up the parameters']),
    ('21', 1, 'Generator monthly test', 30, ARRAY['Run under load and record the run', 'Check fuel, oil and coolant levels', 'Check the battery and charger']),
    ('21', 2, 'Generator yearly service', 365, ARRAY['Change the oil and filters', 'Check the coolant', 'Change the fuel filter', 'Test the transfer switch']),
    ('22', 1, 'UPS inspection', 90, ARRAY['Check alarms and the event log', 'Check batteries and terminals', 'Check room temperature']),
    ('22', 2, 'UPS yearly test', 365, ARRAY['Run a battery test as the maker specifies and record Runtime at load', 'Clean the unit', 'Check connections']),
    ('23', 1, 'Calibration', 365, ARRAY['Calibrate against a reference and record as found and as left', 'Check wiring and mounting', 'Update Calibration due']),
    ('24', 1, 'Control system check', 180, ARRAY['Back up the program and confirm the copy is stored', 'Check the backup battery where fitted and the fault log', 'Clean the cabinet and check its fans and filters']),
    ('25', 1, 'Robot inspection', 90, ARRAY['Check cables and hoses for wear', 'Test emergency stops, guards and interlocks', 'Back up the program']),
    ('25', 2, 'Robot yearly service', 365, ARRAY['Grease or oil the joints as the maker specifies', 'Replace the controller batteries when the maker specifies', 'Check repeatability']),
    ('26', 1, 'Machine tool monthly check', 30, ARRAY['Check coolant level and concentration', 'Check the way lube level', 'Clean chips and filters']),
    ('26', 2, 'Machine tool yearly service', 365, ARRAY['Check spindle and axis backlash and level', 'Change hydraulic and lube filters', 'Test safety interlocks']),
    ('27', 1, 'Press monthly safety check', 30, ARRAY['Test guards, light curtains, two-hand control and emergency stops', 'Check the lubrication system', 'Check for leaks']),
    ('27', 2, 'Press yearly inspection', 365, ARRAY['Check the clutch, brake and stopping time', 'Check the frame and tie rod bolts', 'Change hydraulic oil and filters where fitted']),
    ('28', 1, 'Packaging machine monthly check', 30, ARRAY['Clean and inspect belts, chains and sealing jaws', 'Test guards and interlocks', 'Drain the air filter and check the regulator']),
    ('28', 2, 'Packaging machine service', 180, ARRAY['Lubricate', 'Check wear parts and replace as needed', 'Check sensors']),
    ('29', 1, 'Crane inspection', 90, ARRAY['Check the rope or chain', 'Check the hook and latch', 'Test limit switches and brakes', 'Test the pendant and emergency stop']),
    ('29', 2, 'Crane yearly examination', 365, ARRAY['Thorough examination by a competent person', 'Update Load test due']),
    ('30', 1, 'Forklift monthly check', 30, ARRAY['Check brakes, steering, horn and lights', 'Check forks, chains and mast', 'Check tyres', 'Check the battery or fuel system']),
    ('30', 2, 'Forklift yearly examination', 365, ARRAY['Thorough examination by a competent person', 'Full service as the maker specifies']),
    ('31', 1, 'Vehicle service', 180, ARRAY['Change the oil and filter where the vehicle has an engine', 'Check brakes and tyres', 'Check lights and fluids']),
    ('31', 2, 'Vehicle yearly inspection', 365, ARRAY['Roadworthiness inspection', 'Update Inspection due']),
    ('32', 1, 'Dock door and leveller inspection', 180, ARRAY['Check door springs, cables, rollers and tracks', 'Check the leveller hinge, lip and hydraulics', 'Test safety edges, photo-eyes and restraints']),
    ('33', 1, 'Fire system monthly check', 30, ARRAY['Check gauges', 'Check valves are open and sealed', 'Check the control panel shows no faults']),
    ('33', 2, 'Fire system yearly inspection', 365, ARRAY['Inspection and test by a licensed contractor', 'Update Next inspection']),
    ('34', 1, 'Roof walk', 180, ARRAY['Check the roof surface and flashing', 'Clear drains and gutters', 'Check for standing water and leaks inside']),
    ('34', 2, 'Building yearly survey', 365, ARRAY['Check structure, walls and doors', 'Update Last survey'])
  ) AS library (key, place, title, interval_days, steps)
$$;

-- A starter type's default PM list, with new ids.
CREATE FUNCTION hum_starter_default_pm_list(starter text) RETURNS jsonb
LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', gen_random_uuid(),
           'title', d.title,
           'interval_days', d.interval_days,
           'lead_days', d.lead_days,
           'steps', to_jsonb(d.steps))
         ORDER BY d.place), '[]'::jsonb)
  FROM hum_starter_default_pms() d
  WHERE d.key = starter
$$;

-- As 0009, with each starter type's default PMs.
CREATE OR REPLACE FUNCTION hum_provision_starter_asset_types(org uuid) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  unit_at integer;
  made integer;
BEGIN
  SELECT CASE o.units WHEN 'metric' THEN 2 ELSE 3 END INTO unit_at
    FROM organisation o WHERE o.id = org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organisation % not found', org;
  END IF;
  INSERT INTO asset_type (organisation_id, starter_key, name, drawing, defaults, fields, default_pms)
  SELECT org, s.key, s.name, s.key, s.defaults,
         coalesce((
           SELECT jsonb_agg(jsonb_build_object(
                    'id', gen_random_uuid(),
                    'name', f ->> 0,
                    'kind', f ->> 1,
                    'required', false,
                    'unit', CASE WHEN f ->> 1 = 'number' THEN f ->> unit_at END,
                    'options', CASE WHEN f ->> 1 = 'choice' THEN (
                      SELECT jsonb_agg(jsonb_build_object(
                               'id', gen_random_uuid(), 'label', o, 'removedAt', NULL)
                             ORDER BY i)
                      FROM jsonb_array_elements_text(f -> 2) WITH ORDINALITY AS opt (o, i))
                      ELSE '[]'::jsonb END,
                    'removedAt', NULL,
                    'removedBy', NULL)
                  ORDER BY n)
           FROM jsonb_array_elements(s.fields) WITH ORDINALITY AS field (f, n)
         ), '[]'::jsonb),
         hum_starter_default_pm_list(s.key)
  FROM hum_starter_asset_types() s
  ORDER BY s.key
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS made = ROW_COUNT;
  RETURN made;
END;
$$;

-- Starter types already made get their list, renamed ones too. Only the
-- record stamp runs, so there is no audit entry for each type (as in 0075).
SELECT set_config('hum.actor', 'system:migration', true);
ALTER TABLE asset_type DISABLE TRIGGER USER;
ALTER TABLE asset_type ENABLE TRIGGER hum_record_stamp;
UPDATE asset_type SET default_pms = hum_starter_default_pm_list(starter_key)
WHERE starter_key IS NOT NULL;
ALTER TABLE asset_type ENABLE TRIGGER USER;

-- A copy of a type's default PM on an asset. not_switched_on_yet holds until
-- the first switch-on; start_on holds a filler day until start_on_chosen.
ALTER TABLE pm
  ADD COLUMN copied_from_type_id uuid REFERENCES asset_type (id),
  ADD COLUMN copied_from_type_name text,
  ADD COLUMN copied_position integer CHECK (copied_position >= 1),
  ADD COLUMN not_switched_on_yet boolean NOT NULL DEFAULT false,
  ADD COLUMN start_on_chosen boolean NOT NULL DEFAULT true;

ALTER TABLE pm ADD CONSTRAINT pm_copied_from CHECK (
  (copied_from_type_id IS NULL) = (copied_from_type_name IS NULL)
  AND (copied_from_type_id IS NULL) = (copied_position IS NULL));
ALTER TABLE pm ADD CONSTRAINT pm_not_switched_on_yet CHECK (
  NOT not_switched_on_yet
  OR (switched_off AND copied_from_type_id IS NOT NULL AND schedule IS NULL
      AND next_due_on IS NULL AND next_check_on IS NULL));

-- As 0078. A copy stays Hum's, even when made inside an import.
CREATE OR REPLACE FUNCTION hum_pm_import_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('hum.source', true) = 'import' AND NEW.copied_from_type_id IS NULL THEN
    NEW.switched_off := true;
    NEW.switched_off_reason := 'import';
    NEW.schedule := NULL;
    NEW.next_due_on := NULL;
    NEW.next_check_on := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- As 0078. Hum switched a new copy off, so no person's name is stored. What
-- it was copied from stays, and only the first switch-on ends "not yet".
CREATE OR REPLACE FUNCTION hum_pm_switch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND ((NEW.copied_from_type_id, NEW.copied_from_type_name, NEW.copied_position)
            IS DISTINCT FROM (OLD.copied_from_type_id, OLD.copied_from_type_name, OLD.copied_position)
          OR (NEW.not_switched_on_yet AND NOT OLD.not_switched_on_yet)) THEN
    RAISE EXCEPTION 'pm_copy_fixed';
  END IF;
  IF NOT NEW.switched_off THEN
    NEW.not_switched_on_yet := false;
    NEW.switched_off_by := NULL;
    NEW.switched_off_by_name := NULL;
    NEW.switched_off_at := NULL;
    NEW.switched_off_by_import := false;
  ELSIF TG_OP = 'UPDATE' AND OLD.switched_off THEN
    NEW.switched_off_by := OLD.switched_off_by;
    NEW.switched_off_by_name := OLD.switched_off_by_name;
    NEW.switched_off_at := OLD.switched_off_at;
    NEW.switched_off_by_import := OLD.switched_off_by_import;
  ELSIF NEW.not_switched_on_yet THEN
    NEW.switched_off_by := hum_current_actor();
    NEW.switched_off_by_name := NULL;
    NEW.switched_off_at := clock_timestamp();
    NEW.switched_off_by_import := false;
  ELSE
    NEW.switched_off_by := hum_current_actor();
    NEW.switched_off_by_name := hum_actor_name(hum_current_actor());
    NEW.switched_off_at := clock_timestamp();
    NEW.switched_off_by_import :=
      coalesce(current_setting('hum.source', true) = 'import', false);
  END IF;
  RETURN NEW;
END;
$$;
