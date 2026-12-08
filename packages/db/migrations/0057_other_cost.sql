-- Other cost (#416; Labour and other cost rules 5 and 6).
--
-- A site's other-cost categories are one row like its hold reasons, with
-- the same list shape: Equipment hire, Travel, Consumables and Other until
-- its Admin saves a list. A category is never removed, only retired.
--
-- An other cost is a one-off line on a work order for money spent outside
-- Hum: a description, an amount in the site's currency, a category and an
-- optional receipt photo already on the work order. It is only ever added,
-- from a phone with no signal too. A Supervisor corrects one with a reason
-- until the work order is Closed: the correction is a new row that replaces
-- the line's newest one, and the original stays (rule 5).

CREATE FUNCTION hum_default_other_cost_categories() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT '[
    {"key": "equipment_hire", "name": "Equipment hire", "retired_at": null, "retired_by": null},
    {"key": "travel", "name": "Travel", "retired_at": null, "retired_by": null},
    {"key": "consumables", "name": "Consumables", "retired_at": null, "retired_by": null},
    {"key": "other", "name": "Other", "retired_at": null, "retired_by": null}
  ]'::jsonb
$$;

CREATE TABLE site_other_cost_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- In the order people see them; the hold reasons' list rules (0030).
  categories jsonb NOT NULL CHECK (hum_hold_reasons_ok(categories)),
  -- Catalog keys of starter names no one renamed (see 0047).
  name_keys jsonb NOT NULL DEFAULT '{}',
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
CREATE UNIQUE INDEX site_other_cost_setting_once ON site_other_cost_setting (site_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_other_cost_setting_site_sync_idx ON site_other_cost_setting (site_id, sync_seq);

-- Every category the list had (the defaults, for the first row) stays.
CREATE FUNCTION hum_site_other_cost_setting_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before jsonb := CASE WHEN TG_OP = 'INSERT' THEN hum_default_other_cost_categories()
                       ELSE OLD.categories END;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'other_cost_category_kept';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(before) b
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.categories) n
                      WHERE n ->> 'key' = b ->> 'key')) THEN
    RAISE EXCEPTION 'other_cost_category_kept';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_site_other_cost_setting_rules BEFORE INSERT OR UPDATE ON site_other_cost_setting
  FOR EACH ROW EXECUTE FUNCTION hum_site_other_cost_setting_rules();

-- A starter name keeps its catalog key until an Admin renames it (0047, 0053).
CREATE FUNCTION hum_other_cost_starter_keys() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_object_agg(v ->> 'key', 'session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.' || (v ->> 'key'))
  FROM jsonb_array_elements(hum_default_other_cost_categories()) v
$$;
CREATE FUNCTION hum_other_cost_category_name_keys() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  edited jsonb := nullif(current_setting('hum.edited_starter_names', true), '')::jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(s.key, s.value), '{}') INTO NEW.name_keys
  FROM jsonb_each_text(hum_other_cost_starter_keys()) s
  JOIN jsonb_array_elements(hum_default_other_cost_categories()) starter ON starter ->> 'key' = s.key
  WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.categories) v
                WHERE v ->> 'key' = s.key AND v ->> 'name' = starter ->> 'name')
    AND (TG_OP = 'INSERT' OR OLD.name_keys ? s.key)
    AND NOT coalesce(edited ? s.key, false);
  IF edited IS NOT NULL THEN
    PERFORM set_config('hum.edited_starter_names', '', true);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_starter_keys BEFORE INSERT OR UPDATE ON site_other_cost_setting
  FOR EACH ROW EXECUTE FUNCTION hum_other_cost_category_name_keys();
SELECT hum_attach_record_table('site_other_cost_setting');

CREATE TABLE work_order_other_cost (
  -- The device's id: a phone makes the line with no signal.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  kind text NOT NULL CHECK (kind IN ('added', 'corrected')),
  description text NOT NULL CHECK (
    description = btrim(description,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(description) BETWEEN 1 AND 500
  ),
  -- In the site's currency.
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  category_key text NOT NULL,
  -- The category's name when the line was saved.
  category_name text NOT NULL DEFAULT '',
  category_message_key text,
  -- A photo on the same work order (the media path, #160).
  receipt_media_id uuid REFERENCES media (id),
  -- A correction replaces the line's newest row, with a reason (rule 5).
  replaces_id uuid REFERENCES work_order_other_cost (id),
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  CHECK ((kind = 'corrected') = (replaces_id IS NOT NULL)
     AND (kind = 'corrected') = (reason IS NOT NULL)),
  -- When the money was spent: the device's time, or Hum's receipt if earlier.
  recorded_at timestamptz NOT NULL,
  made_offline boolean NOT NULL DEFAULT false,
  actor_name text NOT NULL DEFAULT '',
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX work_order_other_cost_site_sync_idx ON work_order_other_cost (site_id, sync_seq);
CREATE INDEX work_order_other_cost_work_order_idx ON work_order_other_cost (work_order_id);
-- One correction per row: the first to reach Hum stands.
CREATE UNIQUE INDEX work_order_other_cost_replaces ON work_order_other_cost (replaces_id)
  WHERE replaces_id IS NOT NULL;
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON work_order_other_cost
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON work_order_other_cost
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON work_order_other_cost
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- Every writer: a live work order at the line's site that isn't Closed or
-- Cancelled, a category on the site's list (a retired one only on a line
-- added offline before it was retired; the server refuses it online), and
-- a receipt that is a live photo on the same work order. Only a person
-- acting as Supervisor corrects, once per row, changing something.
CREATE FUNCTION hum_work_order_other_cost_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  prior work_order_other_cost%ROWTYPE;
  category jsonb;
  settings site_other_cost_setting%ROWTYPE;
BEGIN
  IF NEW.kind = 'corrected' THEN
    SELECT * INTO prior FROM work_order_other_cost WHERE id = NEW.replaces_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'other_cost_invalid';
    END IF;
    NEW.site_id := prior.site_id;
    NEW.work_order_id := prior.work_order_id;
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id FOR NO KEY UPDATE;
  IF NOT FOUND OR w.site_id <> NEW.site_id OR w.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'other_cost_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  SELECT * INTO settings FROM site_other_cost_setting WHERE site_id = w.site_id AND deleted_at IS NULL;
  SELECT v INTO category FROM jsonb_array_elements(coalesce(settings.categories, hum_default_other_cost_categories())) v
  WHERE v ->> 'key' = NEW.category_key;
  IF category IS NULL THEN
    RAISE EXCEPTION 'other_cost_category_invalid';
  END IF;
  IF NEW.receipt_media_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM media m
    WHERE m.id = NEW.receipt_media_id AND m.work_order_id = NEW.work_order_id
      AND m.kind = 'photo' AND m.deleted_at IS NULL AND m.purged_at IS NULL) THEN
    RAISE EXCEPTION 'other_cost_receipt_invalid';
  END IF;
  IF NEW.kind = 'corrected' THEN
    IF actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR nullif(current_setting('hum.actor_role', true), '') IS DISTINCT FROM 'Supervisor' THEN
      RAISE EXCEPTION 'other_cost_role_refused';
    END IF;
    IF EXISTS (SELECT 1 FROM work_order_other_cost c WHERE c.replaces_id = prior.id) THEN
      RAISE EXCEPTION 'other_cost_changed';
    END IF;
    IF jsonb_typeof(category -> 'retired_at') <> 'null'
       AND NEW.category_key <> prior.category_key THEN
      RAISE EXCEPTION 'other_cost_category_invalid';
    END IF;
    IF NEW.description = prior.description AND NEW.amount = prior.amount
       AND NEW.category_key = prior.category_key
       AND NEW.receipt_media_id IS NOT DISTINCT FROM prior.receipt_media_id THEN
      RAISE EXCEPTION 'other_cost_unchanged';
    END IF;
    -- The money was spent when the line says, whoever corrects it.
    NEW.recorded_at := prior.recorded_at;
    NEW.made_offline := false;
  ELSE
    NEW.replaces_id := NULL;
    NEW.reason := NULL;
    NEW.recorded_at := least(coalesce(NEW.recorded_at, clock_timestamp()), clock_timestamp());
  END IF;
  IF NEW.kind = 'corrected' AND NEW.category_key = prior.category_key THEN
    NEW.category_name := prior.category_name;
    NEW.category_message_key := prior.category_message_key;
  ELSE
    NEW.category_name := category ->> 'name';
    NEW.category_message_key := coalesce(settings.name_keys, hum_other_cost_starter_keys()) ->> NEW.category_key;
  END IF;
  NEW.actor_name := hum_actor_name(actor);
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_work_order_other_cost_rules BEFORE INSERT ON work_order_other_cost
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_other_cost_rules();

-- Adding and correcting both write an entry; a correction's before value is
-- the row it replaces, so the trail shows what it was.
CREATE FUNCTION hum_other_cost_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  replaced jsonb;
BEGIN
  SELECT to_jsonb(r) INTO replaced FROM work_order_other_cost r WHERE r.id = NEW.replaces_id;
  INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                           before_value, after_value, sync_seq, created_at, created_by)
  SELECT s.organisation_id, NEW.site_id, TG_TABLE_NAME, NEW.id, 'create', replaced,
         to_jsonb(NEW), NEW.sync_seq, NEW.created_at, NEW.created_by
  FROM site s WHERE s.id = NEW.site_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_work_order_other_cost_audit AFTER INSERT ON work_order_other_cost
  FOR EACH ROW EXECUTE FUNCTION hum_other_cost_audit();
