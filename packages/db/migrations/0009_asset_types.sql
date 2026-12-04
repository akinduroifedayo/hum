-- Asset types (#69, Foundation rules 2, 4 and 12) and the least of the asset
-- record that they need: an asset's type and its saved extra-field values.
-- #70 builds the asset form, tree and write API on this table.
--
-- A type is organisation-wide: every site shares it. Its extra fields are an
-- ordered JSON list. Each field and each Choice option keeps one id for life;
-- removing either keeps it with removedAt (and removedBy), never erases it,
-- so assets keep the values they saved. Archiving is deleted_at.
--
-- fields: [{ "id", "name", "kind" (text | number | date | choice | boolean),
--            "required", "unit" (number only, else null),
--            "options": [{ "id", "label", "removedAt" }] (choice only),
--            "removedAt", "removedBy" }]
-- defaults: null (not scored) or { "safety", "production", "quality",
--           "repairCost" }, each 1 to 5.

CREATE FUNCTION hum_criticality_answers_ok(answers jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(answers) = 'object' THEN
    (SELECT count(*) FROM jsonb_object_keys(answers)) = 4
    AND (SELECT bool_and(coalesce(answers -> q IN ('1', '2', '3', '4', '5'), false))
         FROM unnest(ARRAY['safety', 'production', 'quality', 'repairCost']) AS q)
  ELSE false END
$$;

CREATE FUNCTION hum_is_date(value text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN value ~ '^\d{4}-\d{2}-\d{2}$' AND to_char(value::date, 'YYYY-MM-DD') = value;
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;

CREATE TABLE asset_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  -- Match the whitespace and line terminators removed by JavaScript trim().
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 200
  ),
  -- The starter library row ("01" to "34"); null on a custom type.
  starter_key text CHECK (starter_key ~ '^(0[1-9]|[12][0-9]|3[0-4])$'),
  -- The line drawing, by starter row; null uses the fallback drawing.
  drawing text CHECK (drawing ~ '^(0[1-9]|[12][0-9]|3[0-4])$'),
  defaults jsonb CHECK (defaults IS NULL OR hum_criticality_answers_ok(defaults)),
  fields jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fields) = 'array'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
-- Archived types keep their name, so bringing one back never clashes.
CREATE UNIQUE INDEX asset_type_name_once ON asset_type (organisation_id, lower(name));
CREATE UNIQUE INDEX asset_type_starter_once ON asset_type (organisation_id, starter_key);

-- An asset of a site. #70 adds location, parent, make, model and the rest.
CREATE TABLE asset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  asset_type_id uuid REFERENCES asset_type (id),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 200
  ),
  -- AST-0001, AST-0002, ... per site; only the server assigns it (Foundation
  -- rule 3), in hum_asset_rules() below.
  code text NOT NULL,
  state text NOT NULL DEFAULT 'in_service'
    CHECK (state IN ('in_service', 'out_of_service', 'in_storage', 'retired')),
  -- Extra-field values by field id: text, number, date (YYYY-MM-DD), true or
  -- false, or a Choice option's id. A blank value is left out.
  field_values jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(field_values) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE INDEX asset_site_sync_idx ON asset (site_id, sync_seq);
CREATE INDEX asset_type_idx ON asset (asset_type_id);
CREATE UNIQUE INDEX asset_site_code_idx ON asset (site_id, code);

-- A type's rules, for every writer. Writing a type locks its row, and every
-- asset write holds a share lock on its type (below), so a type change and an
-- asset write are judged one after the other.
CREATE FUNCTION hum_asset_type_rules() RETURNS trigger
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

  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  IF NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
     OR NEW.starter_key IS DISTINCT FROM OLD.starter_key THEN
    RAISE EXCEPTION 'asset_type_fixed';
  END IF;

  -- Archived: read-only until it is brought back.
  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NOT NULL
     AND (NEW.name, NEW.drawing, NEW.defaults, NEW.fields)
         IS DISTINCT FROM (OLD.name, OLD.drawing, OLD.defaults, OLD.fields) THEN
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

CREATE TRIGGER hum_a_asset_type_rules BEFORE INSERT OR UPDATE ON asset_type
  FOR EACH ROW EXECUTE FUNCTION hum_asset_type_rules();

-- An asset's rules, for every writer (#70's API, sync, imports). Its type is
-- one of its organisation's, live when the asset takes it, and each new or
-- changed value fits a live field and a live option. A value the asset
-- already holds stays as it is, even once its field or option is removed.
CREATE FUNCTION hum_asset_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n numeric;
  t asset_type%ROWTYPE;
  saved record;
  field jsonb;
  site_org uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'asset_site_fixed';
  END IF;

  -- Any code sent with the insert is replaced: the server owns it. The lock
  -- judges one site's creates one at a time, so two can't take one code.
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('asset:' || NEW.site_id::text, 0));
    SELECT coalesce(max(substring(a.code FROM '^AST-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM asset a WHERE a.site_id = NEW.site_id;
    NEW.code := 'AST-' || lpad(n::text, greatest(4, length(n::text)), '0');
  -- #73 lets a person edit the code; until then it never changes.
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'asset_code_fixed';
  END IF;

  IF NEW.asset_type_id IS NULL THEN
    IF NEW.field_values <> '{}'::jsonb THEN
      RAISE EXCEPTION 'asset_value_unknown_field';
    END IF;
    RETURN NEW;
  END IF;

  SELECT * INTO t FROM asset_type WHERE id = NEW.asset_type_id FOR SHARE;
  SELECT s.organisation_id INTO site_org FROM site s WHERE s.id = NEW.site_id;
  IF t.organisation_id IS DISTINCT FROM site_org THEN
    RAISE EXCEPTION 'asset_type_other_organisation';
  END IF;
  IF t.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
     AND (TG_OP = 'INSERT' OR NEW.asset_type_id IS DISTINCT FROM OLD.asset_type_id
          OR OLD.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'asset_type_archived';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.asset_type_id = OLD.asset_type_id THEN
    NEW.field_values := coalesce((
      SELECT jsonb_object_agg(f ->> 'id', OLD.field_values -> (f ->> 'id'))
      FROM jsonb_array_elements(t.fields) AS f
      WHERE f ->> 'removedAt' IS NOT NULL AND OLD.field_values ? (f ->> 'id')
    ), '{}'::jsonb) || NEW.field_values;
  END IF;

  FOR saved IN SELECT key, value FROM jsonb_each(NEW.field_values) LOOP
    IF TG_OP = 'UPDATE' AND NEW.asset_type_id = OLD.asset_type_id
       AND OLD.field_values -> saved.key = saved.value THEN
      CONTINUE;
    END IF;
    field := NULL;
    SELECT f INTO field FROM jsonb_array_elements(t.fields) AS f
      WHERE f ->> 'id' = saved.key;
    IF field IS NULL THEN
      RAISE EXCEPTION 'asset_value_unknown_field';
    END IF;
    IF field ->> 'removedAt' IS NOT NULL THEN
      RAISE EXCEPTION 'asset_value_field_removed';
    END IF;
    IF NOT coalesce(CASE field ->> 'kind'
         WHEN 'text' THEN jsonb_typeof(saved.value) = 'string'
           AND btrim(saved.value #>> '{}') <> ''
           AND length(saved.value #>> '{}') <= 1000
         WHEN 'number' THEN jsonb_typeof(saved.value) = 'number'
         WHEN 'boolean' THEN jsonb_typeof(saved.value) = 'boolean'
         WHEN 'date' THEN jsonb_typeof(saved.value) = 'string'
           AND hum_is_date(saved.value #>> '{}')
         WHEN 'choice' THEN jsonb_typeof(saved.value) = 'string'
           AND EXISTS (SELECT 1 FROM jsonb_array_elements(field -> 'options') AS o
                       WHERE o ->> 'id' = saved.value #>> '{}'
                         AND o ->> 'removedAt' IS NULL)
       END, false) THEN
      RAISE EXCEPTION 'asset_value_invalid';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_asset_rules BEFORE INSERT OR UPDATE ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_asset_rules();

SELECT hum_attach_record_table('asset_type');
SELECT hum_attach_record_table('asset');

-- The 34 starter types, as specs/starter-asset-types.md has them (checked by
-- packages/db/test/starter-asset-types.test.ts). A field is
-- [name, kind, metric unit, US unit] for a Number with a unit, or
-- [name, "choice", [options]], or [name, kind]. No starter field is required.
CREATE FUNCTION hum_starter_asset_types()
RETURNS TABLE (key text, name text, defaults jsonb, fields jsonb)
LANGUAGE sql IMMUTABLE AS $$
  SELECT key, name,
         jsonb_build_object('safety', s, 'production', p, 'quality', q, 'repairCost', r),
         fields::jsonb
  FROM (VALUES
    ('01', 'Motor', 3, 4, 2, 3, '[["Rated power","number","kW","hp"],["Voltage","number","V","V"],["Speed","number","RPM","RPM"],["Frame size","text"]]'),
    ('02', 'Pump', 3, 4, 3, 3, '[["Flow rate","number","L/min","gpm"],["Head","number","m","ft"],["Seal type","choice",["Mechanical","Packing","Magnetic drive","Diaphragm","Other"]],["Fluid","text"]]'),
    ('03', 'Gearbox', 2, 4, 2, 3, '[["Gear ratio","text"],["Oil grade","text"],["Oil capacity","number","L","gal"]]'),
    ('04', 'Conveyor', 3, 4, 2, 3, '[["Belt width","number","mm","in"],["Length","number","m","ft"],["Belt speed","number","m/s","ft/min"],["Drive power","number","kW","hp"]]'),
    ('05', 'Compressor', 4, 5, 3, 4, '[["Discharge pressure","number","bar","psi"],["Capacity","number","m³/min","cfm"],["Drive power","number","kW","hp"],["Oil type","text"]]'),
    ('06', 'Fan or blower', 2, 3, 2, 2, '[["Airflow","number","m³/h","cfm"],["Static pressure","number","Pa","inH₂O"],["Drive type","choice",["Direct drive","Belt drive","Gear drive","Other"]]]'),
    ('07', 'Valve', 3, 3, 3, 2, '[["Valve type","choice",["Ball","Butterfly","Gate","Globe","Check","Diaphragm","Relief","Control","Other"]],["Nominal size","number","DN","NPS (in)"],["Pressure rating","number","bar","psi"]]'),
    ('08', 'Actuator', 3, 3, 3, 2, '[["Actuation","choice",["Pneumatic","Electric","Hydraulic","Manual","Other"]],["Fail position","choice",["Fail closed","Fail open","Fail in place","Other"]],["Supply pressure","number","bar","psi"]]'),
    ('09', 'Heat exchanger', 3, 4, 4, 4, '[["Design","choice",["Plate","Shell and tube","Air cooled","Spiral","Coil","Other"]],["Duty","number","kW","kW"],["Max pressure","number","bar","psi"],["Max temperature","number","°C","°F"]]'),
    ('10', 'Boiler', 5, 5, 3, 5, '[["Fuel","choice",["Natural gas","Fuel oil","Dual fuel","Electric","Propane","Biomass","Other"]],["Steam capacity","number","kg/h","lb/h"],["Working pressure","number","bar","psi"],["Inspection due","date"]]'),
    ('11', 'Chiller', 3, 5, 4, 4, '[["Cooling capacity","number","kW","kW"],["Refrigerant","text"],["Charge weight","number","kg","lb"],["Glycol %","number","%","%"]]'),
    ('12', 'Cooling tower', 4, 4, 3, 4, '[["Heat rejection","number","kW","kW"],["Water flow","number","L/min","gpm"],["Cells","number"]]'),
    ('13', 'Air handling unit', 3, 3, 4, 3, '[["Supply airflow","number","m³/h","cfm"],["Filter grade","text"],["Zone served","text"]]'),
    ('14', 'Tank or vessel', 4, 4, 4, 4, '[["Capacity","number","L","gal"],["Material","choice",["Stainless steel","Carbon steel","Plastic","Fibreglass","Lined steel","Other"]],["Contents","text"],["Design pressure","number","bar","psi"]]'),
    ('15', 'Piping section', 3, 3, 3, 3, '[["Material","choice",["Stainless steel","Carbon steel","Galvanised steel","Copper","PVC","HDPE","Other"]],["Nominal size","number","DN","NPS (in)"],["Service","text"],["Design pressure","number","bar","psi"],["Insulated","boolean"]]'),
    ('16', 'Filter', 2, 3, 4, 2, '[["Micron rating","number","µm","µm"],["Element code","text"],["Max differential","number","bar","psi"]]'),
    ('17', 'Mixer or agitator', 3, 4, 4, 3, '[["Power","number","kW","hp"],["Shaft speed","number","RPM","RPM"],["Impeller type","choice",["Propeller","Turbine","Paddle","Anchor","Ribbon","High-shear","Other"]]]'),
    ('18', 'Electrical panel', 5, 4, 2, 4, '[["Voltage","number","V","V"],["Rated current","number","A","A"],["Arc flash cal","number","cal/cm²","cal/cm²"]]'),
    ('19', 'Transformer', 5, 5, 2, 5, '[["Rating","number","kVA","kVA"],["Primary / secondary","text"],["Cooling type","choice",["Dry type","Oil-filled","Cast resin","Water-cooled","Other"]]]'),
    ('20', 'Variable speed drive', 3, 4, 2, 3, '[["Rated power","number","kW","hp"],["Input voltage","number","V","V"],["Firmware","text"]]'),
    ('21', 'Generator', 4, 5, 2, 5, '[["Standby rating","number","kVA","kVA"],["Fuel type","choice",["Diesel","Natural gas","Propane","Dual fuel","Other"]],["Tank capacity","number","L","gal"],["Transfer switch","text"]]'),
    ('22', 'UPS or battery system', 3, 4, 3, 3, '[["Rating","number","kVA","kVA"],["Runtime at load","number","min","min"],["Battery replaced","date"]]'),
    ('23', 'Sensor or instrument', 3, 3, 4, 2, '[["Measured variable","choice",["Temperature","Pressure","Flow","Level","Vibration","Speed","pH","Weight","Other"]],["Range","text"],["Output signal","choice",["4–20 mA","0–10 V","Digital on/off","RTD / thermocouple","HART","Fieldbus","Other"]],["Calibration due","date"]]'),
    ('24', 'Control system (PLC)', 4, 5, 4, 4, '[["CPU family","text"],["Firmware","text"],["IP address","text"]]'),
    ('25', 'Robot', 5, 5, 4, 5, '[["Payload","number","kg","lb"],["Reach","number","mm","in"],["Axes","number"],["Controller","text"]]'),
    ('26', 'Machine tool', 4, 4, 4, 4, '[["Spindle speed","number","RPM","RPM"],["Axes","number"],["Coolant type","text"]]'),
    ('27', 'Press', 5, 4, 3, 4, '[["Capacity","number","t","ton (US)"],["Stroke","number","mm","in"],["Drive type","choice",["Hydraulic","Mechanical","Pneumatic","Servo","Other"]]]'),
    ('28', 'Packaging machine', 3, 5, 4, 4, '[["Line speed","number","packs/min","packs/min"],["Format range","text"],["Air supply","number","bar","psi"],["Washdown rated","boolean"]]'),
    ('29', 'Crane or hoist', 5, 3, 2, 4, '[["Safe working load","number","t","ton (US)"],["Span","number","m","ft"],["Lift height","number","m","ft"],["Load test due","date"]]'),
    ('30', 'Forklift', 4, 3, 2, 3, '[["Power source","choice",["Electric","Propane (LPG)","Diesel","Natural gas","Other"]],["Capacity","number","kg","lb"],["Max lift height","number","m","ft"],["Tyre type","choice",["Cushion","Solid pneumatic","Air pneumatic","Non-marking","Other"]]]'),
    ('31', 'Vehicle', 4, 2, 1, 3, '[["Registration","text"],["VIN","text"],["Fuel type","choice",["Diesel","Gasoline","Electric","Hybrid","Propane (LPG)","Other"]],["Gross weight","number","kg","lb"],["Inspection due","date"]]'),
    ('32', 'Dock door or leveller', 4, 3, 2, 3, '[["Bay number","text"],["Door type","choice",["Sectional overhead","Roll-up","High-speed","Sliding","Pit leveller","Edge-of-dock leveller","Other"]],["Leveller capacity","number","t","ton (US)"]]'),
    ('33', 'Fire protection system', 5, 3, 2, 4, '[["System type","choice",["Wet sprinkler","Dry sprinkler","Pre-action","Deluge","Foam","Clean agent","Fire alarm","Other"]],["Zone covered","text"],["Next inspection","date"]]'),
    ('34', 'Building or roof', 3, 3, 3, 4, '[["Structure type","choice",["Steel frame","Pre-engineered metal","Concrete","Masonry","Wood frame","Other"]],["Floor area","number","m²","ft²"],["Roof material","text"],["Drainage zone","text"],["Last survey","date"]]')
  ) AS library (key, name, s, p, q, r, fields)
$$;

-- Gives an organisation every starter type it lacks, in its units, with new
-- field and option ids. A type it already has is left as it is (its fields
-- and defaults may have been changed), so running it again is safe.
CREATE FUNCTION hum_provision_starter_asset_types(org uuid) RETURNS integer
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
  INSERT INTO asset_type (organisation_id, starter_key, name, drawing, defaults, fields)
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
         ), '[]'::jsonb)
  FROM hum_starter_asset_types() s
  ORDER BY s.key
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS made = ROW_COUNT;
  RETURN made;
END;
$$;

-- Organisations set up before this migration get the library now. New ones
-- get it in the first-run transaction (apps/server/src/auth.ts).
SELECT set_config('hum.actor', 'system:migration', true);
SELECT hum_provision_starter_asset_types(id) FROM organisation WHERE deleted_at IS NULL;
