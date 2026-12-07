-- Close-out by hand (#162; WO rules 10, 11 and 23).
--
-- Each site chooses, per work type, which close-out fields Complete and
-- Close wait for and whether the type closes automatically, and keeps its
-- own Problem, Cause and Remedy lists per work type. A site with no row
-- uses WO rule 11's fields (`hum_default_closeout_rules()`) and the starter
-- lists in `@hum/session` (`DEFAULT_PICK_LISTS`). An entry is never removed:
-- retiring hides it from new close-outs and old ones keep it.
--
-- A work order's close-out is one record with the work order's own id:
-- problem, cause and remedy (a list entry's name as given, or Other with
-- its words), parts typed with a quantity and kept as typed (Q11; an empty
-- list is "No parts used"), and a note. Its fields change by field, so two
-- people's edits clash in the Conflict Inbox (WO rule 19). Time worked is
-- never typed: it is the time people logged (#158).
--
-- Confirming stamps who confirmed and when, and, in someone's place (Q8),
-- for whom and why. Any later edit to a field clears it, so what is
-- confirmed is what someone saw. Complete and Close wait for the required
-- fields and, when a typed field is required, the confirm.

CREATE FUNCTION hum_closeout_text_ok(value text, longest integer) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT value = btrim(value,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(value) BETWEEN 1 AND longest
$$;

CREATE FUNCTION hum_closeout_rules_ok(rules jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  kind text;
  rule jsonb;
BEGIN
  IF jsonb_typeof(rules) IS DISTINCT FROM 'object'
     OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(rules) k)
        IS DISTINCT FROM ARRAY['breakdown', 'corrective', 'improvement',
                               'inspection', 'preventive', 'safety'] THEN
    RETURN false;
  END IF;
  FOR kind, rule IN SELECT * FROM jsonb_each(rules) LOOP
    IF jsonb_typeof(rule) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(rule) k)
          IS DISTINCT FROM ARRAY['close_automatically', 'required']
       OR jsonb_typeof(rule -> 'close_automatically') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(rule -> 'required') IS DISTINCT FROM 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(rule -> 'required') f
                  WHERE jsonb_typeof(f) IS DISTINCT FROM 'string'
                     OR f #>> '{}' NOT IN ('problem', 'cause', 'remedy', 'time',
                                           'parts', 'checklist'))
       OR (SELECT count(DISTINCT f) FROM jsonb_array_elements(rule -> 'required') f)
          <> jsonb_array_length(rule -> 'required') THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE FUNCTION hum_closeout_lists_ok(lists jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  kind text;
  three jsonb;
  list jsonb;
  item jsonb;
BEGIN
  IF jsonb_typeof(lists) IS DISTINCT FROM 'object'
     OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(lists) k)
        IS DISTINCT FROM ARRAY['breakdown', 'corrective', 'improvement',
                               'inspection', 'preventive', 'safety'] THEN
    RETURN false;
  END IF;
  FOR kind, three IN SELECT * FROM jsonb_each(lists) LOOP
    IF jsonb_typeof(three) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(three) k)
          IS DISTINCT FROM ARRAY['cause', 'problem', 'remedy'] THEN
      RETURN false;
    END IF;
    FOR list IN SELECT v FROM jsonb_each(three) e(k, v) LOOP
      IF jsonb_typeof(list) IS DISTINCT FROM 'array'
         OR jsonb_array_length(list) > 100
         OR (SELECT count(DISTINCT v ->> 'key') FROM jsonb_array_elements(list) v)
            <> jsonb_array_length(list) THEN
        RETURN false;
      END IF;
      FOR item IN SELECT * FROM jsonb_array_elements(list) LOOP
        IF jsonb_typeof(item) IS DISTINCT FROM 'object'
           OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
              IS DISTINCT FROM ARRAY['key', 'name', 'retired_at', 'retired_by']
           OR jsonb_typeof(item -> 'key') IS DISTINCT FROM 'string'
           OR (item ->> 'key') !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
           OR item ->> 'key' = 'other'
           OR jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
           OR NOT hum_closeout_text_ok(item ->> 'name', 120)
           OR jsonb_typeof(item -> 'retired_at') NOT IN ('string', 'null')
           OR jsonb_typeof(item -> 'retired_by') NOT IN ('string', 'null')
           OR (jsonb_typeof(item -> 'retired_at') = 'null')
              <> (jsonb_typeof(item -> 'retired_by') = 'null') THEN
          RETURN false;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  RETURN true;
END;
$$;

-- WO rule 11's fields, the ones a site with no row uses. `DEFAULT_CLOSE_OUT_RULES`
-- in `@hum/session` is the same; `close-out.test.ts` in the db tests checks it.
CREATE FUNCTION hum_default_closeout_rules() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT '{
    "breakdown": {"required": ["problem", "cause", "remedy", "time", "parts"], "close_automatically": false},
    "corrective": {"required": ["problem", "cause", "remedy", "time", "parts"], "close_automatically": false},
    "preventive": {"required": ["checklist", "time"], "close_automatically": false},
    "inspection": {"required": ["checklist", "time"], "close_automatically": false},
    "safety": {"required": ["problem", "cause", "remedy", "time", "parts"], "close_automatically": false},
    "improvement": {"required": ["checklist", "time"], "close_automatically": false}
  }'::jsonb
$$;

CREATE TABLE site_closeout_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  rules jsonb NOT NULL CHECK (hum_closeout_rules_ok(rules)),
  lists jsonb NOT NULL CHECK (hum_closeout_lists_ok(lists)),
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
CREATE UNIQUE INDEX site_closeout_setting_once ON site_closeout_setting (site_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_closeout_setting_site_sync_idx ON site_closeout_setting (site_id, sync_seq);

-- Nothing on a list is ever removed: every key a list had stays on it.
-- (The first row's lists are checked against the starter lists by the one
-- writer, `saveCloseOutSetting`.)
CREATE FUNCTION hum_site_closeout_setting_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'closeout_entry_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'closeout_entry_kept';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_each(OLD.lists) t(kind, three),
         jsonb_each(three) l(which, list),
         jsonb_array_elements(list) b
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.lists -> kind -> which) n
      WHERE n ->> 'key' = b ->> 'key')) THEN
    RAISE EXCEPTION 'closeout_entry_kept';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_site_closeout_setting_rules BEFORE INSERT OR UPDATE ON site_closeout_setting
  FOR EACH ROW EXECUTE FUNCTION hum_site_closeout_setting_rules();
SELECT hum_attach_record_table('site_closeout_setting');

-- A site's rules now: its row, or WO rule 11's.
CREATE FUNCTION hum_closeout_rules_at(site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT s.rules FROM site_closeout_setting s
     WHERE s.site_id = site AND s.deleted_at IS NULL),
    hum_default_closeout_rules())
$$;

CREATE FUNCTION hum_closeout_pick_ok(pick jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT pick IS NULL OR (
    jsonb_typeof(pick) = 'object'
    AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(pick) k) = ARRAY['key', 'text']
    AND jsonb_typeof(pick -> 'key') = 'string'
    AND (pick ->> 'key') ~ '^[a-z0-9][a-z0-9_-]{0,39}$'
    AND jsonb_typeof(pick -> 'text') = 'string'
    AND hum_closeout_text_ok(pick ->> 'text', 200))
$$;

CREATE FUNCTION hum_closeout_parts_ok(parts jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT parts IS NULL OR (
    jsonb_typeof(parts) = 'array'
    AND jsonb_array_length(parts) <= 100
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(parts) p
      WHERE jsonb_typeof(p) IS DISTINCT FROM 'object'
         OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k)
            IS DISTINCT FROM ARRAY['name', 'quantity']
         OR jsonb_typeof(p -> 'name') IS DISTINCT FROM 'string'
         OR NOT hum_closeout_text_ok(p ->> 'name', 200)
         OR jsonb_typeof(p -> 'quantity') IS DISTINCT FROM 'number'
         OR (p ->> 'quantity')::numeric <= 0
         OR (p ->> 'quantity')::numeric > 1000000
         OR (p ->> 'quantity')::numeric <> round((p ->> 'quantity')::numeric, 3)))
$$;

CREATE TABLE work_order_closeout (
  -- The work order's own id: one close-out per work order.
  id uuid PRIMARY KEY REFERENCES work_order (id),
  site_id uuid NOT NULL REFERENCES site (id),
  problem jsonb CHECK (hum_closeout_pick_ok(problem)),
  cause jsonb CHECK (hum_closeout_pick_ok(cause)),
  remedy jsonb CHECK (hum_closeout_pick_ok(remedy)),
  -- Null: not given. Empty: "No parts used", an explicit answer.
  parts_used jsonb CHECK (hum_closeout_parts_ok(parts_used)),
  note text CHECK (hum_closeout_text_ok(note, 2000)),
  confirmed_at timestamptz,
  confirmed_by text,
  confirmed_by_name text,
  confirmed_for uuid REFERENCES person (id),
  confirmed_for_name text,
  confirm_reason text CHECK (confirm_reason IN ('has_left', 'access_ended', 'other')),
  confirm_note text CHECK (hum_closeout_text_ok(confirm_note, 500)),
  CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL)
     AND (confirmed_at IS NULL) = (confirmed_by_name IS NULL)),
  CHECK ((confirmed_for IS NULL) = (confirm_reason IS NULL)
     AND (confirmed_for IS NULL) = (confirmed_for_name IS NULL)),
  CHECK (confirmed_for IS NULL OR confirmed_at IS NOT NULL),
  CHECK (confirm_note IS NULL OR confirm_reason IS NOT NULL),
  CHECK (confirm_reason IS DISTINCT FROM 'other' OR confirm_note IS NOT NULL),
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
CREATE INDEX work_order_closeout_site_sync_idx ON work_order_closeout (site_id, sync_seq);

-- Every writer (the close-out API, sync, a reviewer's accept) goes through
-- these rules. The list entries and who may write are checked by the one
-- authority, `applyCloseOutEdit` and `applyCloseOutCommand`.
CREATE FUNCTION hum_work_order_closeout_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  confirming boolean;
  edited boolean;
BEGIN
  IF NEW.deleted_at IS NOT NULL
     OR (TG_OP = 'UPDATE' AND NEW.site_id IS DISTINCT FROM OLD.site_id) THEN
    RAISE EXCEPTION 'work_order_closeout_kept';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.id;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'work_order_closeout_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  confirming := NEW.confirmed_at IS NOT NULL AND (TG_OP = 'INSERT'
    OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at);
  edited := TG_OP = 'UPDATE' AND (NEW.problem, NEW.cause, NEW.remedy,
    NEW.parts_used, NEW.note) IS DISTINCT FROM (OLD.problem, OLD.cause,
    OLD.remedy, OLD.parts_used, OLD.note);
  IF confirming THEN
    NEW.confirmed_at := clock_timestamp();
    NEW.confirmed_by := actor;
    NEW.confirmed_by_name := hum_actor_name(actor);
    IF NEW.confirmed_for IS NOT NULL THEN
      IF NEW.confirmed_for::text = actor THEN
        RAISE EXCEPTION 'work_order_closeout_confirm_for_invalid';
      END IF;
      NEW.confirmed_for_name := (SELECT p.name FROM person p WHERE p.id = NEW.confirmed_for);
    ELSE
      -- A confirm of one's own replaces one made in their place.
      NEW.confirmed_for_name := NULL;
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    IF (NEW.confirmed_by, NEW.confirmed_by_name, NEW.confirmed_for,
        NEW.confirmed_for_name, NEW.confirm_reason, NEW.confirm_note)
       IS DISTINCT FROM (NULL::text, NULL::text, NULL::uuid, NULL::text, NULL::text, NULL::text) THEN
      RAISE EXCEPTION 'work_order_closeout_kept';
    END IF;
  ELSIF (NEW.confirmed_by, NEW.confirmed_by_name, NEW.confirmed_for,
         NEW.confirmed_for_name, NEW.confirm_reason, NEW.confirm_note)
        IS DISTINCT FROM (OLD.confirmed_by, OLD.confirmed_by_name, OLD.confirmed_for,
         OLD.confirmed_for_name, OLD.confirm_reason, OLD.confirm_note) THEN
    RAISE EXCEPTION 'work_order_closeout_kept';
  ELSIF edited THEN
    -- What is confirmed is what someone saw: an edit needs a new confirm.
    NEW.confirmed_at := NULL;
    NEW.confirmed_by := NULL;
    NEW.confirmed_by_name := NULL;
    NEW.confirmed_for := NULL;
    NEW.confirmed_for_name := NULL;
    NEW.confirm_reason := NULL;
    NEW.confirm_note := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_work_order_closeout_rules BEFORE INSERT OR UPDATE ON work_order_closeout
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_closeout_rules();
SELECT hum_attach_record_table('work_order_closeout');

-- What a work order still needs before Complete or Close, as a refusal
-- code, or null (`closeOutMissing` in `@hum/session` is the same rule): each
-- required field filled, time worked logged by someone, and a close-out
-- with a typed field required confirmed. No checklist exists yet (#171).
CREATE FUNCTION hum_closeout_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  required text[] := ARRAY(SELECT jsonb_array_elements_text(
    hum_closeout_rules_at(w.site_id) -> w.work_type -> 'required'));
  c work_order_closeout%ROWTYPE;
BEGIN
  SELECT * INTO c FROM work_order_closeout WHERE id = w.id;
  IF ('problem' = ANY (required) AND c.problem IS NULL)
     OR ('cause' = ANY (required) AND c.cause IS NULL)
     OR ('remedy' = ANY (required) AND c.remedy IS NULL)
     OR ('parts' = ANY (required) AND c.parts_used IS NULL)
     OR ('time' = ANY (required) AND NOT EXISTS (
           SELECT 1 FROM work_order_time t
           WHERE t.work_order_id = w.id AND t.kind IN ('start', 'manual'))) THEN
    RETURN 'work_order_closeout_incomplete';
  END IF;
  IF required && ARRAY['problem', 'cause', 'remedy', 'parts'] AND c.confirmed_at IS NULL THEN
    RETURN 'work_order_closeout_unconfirmed';
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION hum_work_order_closeout_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  refusal text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('complete', 'closed') THEN
    refusal := hum_closeout_refusal(NEW);
    IF refusal IS NOT NULL THEN
      RAISE EXCEPTION '%', refusal;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- After the hold, media and plan gates, so their refusals come first.
CREATE TRIGGER hum_c_work_order_closeout_gate BEFORE UPDATE OF status ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_closeout_gate();
