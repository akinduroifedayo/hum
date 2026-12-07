-- Checklists on work orders (#171; WO rule 22, PM rule 11).
--
-- A checklist is the work order's steps, each a pass or fail, a reading
-- with limits, or a note, grouped by section in order; any step can be
-- Required. A Planner builds it (role table) on the web.
--
-- Results and the sign-off are only ever added (Implementation Decisions:
-- "checklist steps" cannot conflict), so they are add-only tables, written
-- from phones with no signal. Two results for one step both stay; the first
-- to reach Hum (lowest sync_seq) counts. Once any result exists, the steps
-- already there never change and are never removed; new ones can be added
-- until sign-off. A result that reaches Hum after sign-off waits in the
-- review queue (late reason `signed_off`) and is filed only if accepted.
--
-- Templates are per site and hold their steps as one JSON list: applying one
-- copies the steps into the work order, so a later edit of the template
-- never reaches a copy.

CREATE TABLE checklist_step (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  -- The section's heading; '' for steps under no heading. Sections show in
  -- the order of their first step.
  section text NOT NULL DEFAULT '' CHECK (
    section = btrim(section,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(section) <= 120
  ),
  position integer NOT NULL CHECK (position > 0),
  kind text NOT NULL CHECK (kind IN ('pass_fail', 'reading', 'note')),
  title text NOT NULL CHECK (
    title = btrim(title,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(title) BETWEEN 1 AND 200
  ),
  required boolean NOT NULL DEFAULT false,
  reading_min numeric CHECK (reading_min BETWEEN -1e12 AND 1e12),
  reading_max numeric CHECK (reading_max BETWEEN -1e12 AND 1e12),
  reading_unit text CHECK (
    reading_unit = btrim(reading_unit,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reading_unit) BETWEEN 1 AND 20
  ),
  CHECK (kind = 'reading'
    OR (reading_min IS NULL AND reading_max IS NULL AND reading_unit IS NULL)),
  CHECK (reading_min IS NULL OR reading_max IS NULL OR reading_min <= reading_max),
  -- The template it was copied from, if any; the copy is the work order's own.
  from_template_id uuid,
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
CREATE INDEX checklist_step_site_sync_idx ON checklist_step (site_id, sync_seq);
CREATE INDEX checklist_step_work_order_idx ON checklist_step (work_order_id, position);

CREATE TABLE checklist_result (
  -- Made on the phone, so a replay names the same result.
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  step_id uuid NOT NULL REFERENCES checklist_step (id),
  -- Exactly one, the one the step's kind takes: pass or fail (no third), a
  -- valid number (outside the limits is still recorded), or a note.
  outcome text CHECK (outcome IN ('pass', 'fail')),
  reading numeric CHECK (reading BETWEEN -1e12 AND 1e12),
  note text CHECK (
    note = btrim(note,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(note) BETWEEN 1 AND 2000
  ),
  CHECK (num_nonnulls(outcome, reading, note) = 1),
  -- When the person recorded it, by the device's clock (never later than Hum's).
  recorded_at timestamptz NOT NULL,
  recorded_by_name text NOT NULL DEFAULT '',
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX checklist_result_site_sync_idx ON checklist_result (site_id, sync_seq);
CREATE INDEX checklist_result_work_order_idx ON checklist_result (work_order_id, sync_seq);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON checklist_result
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON checklist_result
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON checklist_result
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

CREATE TABLE checklist_signoff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- One sign-off per work order: the person who completed the checklist.
  work_order_id uuid NOT NULL UNIQUE REFERENCES work_order (id),
  -- When they signed, by the device's clock (never later than Hum's).
  signed_at timestamptz NOT NULL,
  -- Their name then (WO rule 22).
  signed_by_name text NOT NULL DEFAULT '',
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX checklist_signoff_site_sync_idx ON checklist_signoff (site_id, sync_seq);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON checklist_signoff
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON checklist_signoff
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON checklist_signoff
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- Whether a work order's checklist has a result: from then on its steps
-- stay as they are (WO rule 22).
CREATE FUNCTION hum_checklist_started(work_order uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM checklist_result r WHERE r.work_order_id = work_order)
$$;

-- A required live step with no result: Complete waits for it (WO rule 22).
CREATE FUNCTION hum_checklist_blank_required(work_order uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM checklist_step s
    WHERE s.work_order_id = work_order AND s.deleted_at IS NULL AND s.required
      AND NOT EXISTS (SELECT 1 FROM checklist_result r WHERE r.step_id = s.id))
$$;

-- Every writer of a step. The work order's row lock orders a step change
-- against a first result or sign-off, so neither crosses the other.
CREATE FUNCTION hum_checklist_step_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.work_order_id, NEW.from_template_id)
     IS DISTINCT FROM (OLD.site_id, OLD.work_order_id, OLD.from_template_id) THEN
    RAISE EXCEPTION 'checklist_step_invalid';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.from_template_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM checklist_template t
    WHERE t.id = NEW.from_template_id AND t.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'checklist_step_invalid';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id FOR NO KEY UPDATE;
  IF NOT FOUND OR w.site_id <> NEW.site_id OR w.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'checklist_step_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF EXISTS (SELECT 1 FROM checklist_signoff o WHERE o.work_order_id = NEW.work_order_id) THEN
    RAISE EXCEPTION 'checklist_signed_off';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'checklist_step_removed';
    END IF;
    IF hum_checklist_started(NEW.work_order_id) THEN
      RAISE EXCEPTION 'checklist_frozen';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_checklist_step_rules BEFORE INSERT OR UPDATE ON checklist_step
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_step_rules();
SELECT hum_attach_record_table('checklist_step');

-- Every writer of a result: a live step of the same work order, the value
-- its kind takes, never on Closed or Cancelled work (an accepted late entry
-- on a Closed one is filed after its reopen), stamped from the actor.
CREATE FUNCTION hum_checklist_result_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
  s checklist_step%ROWTYPE;
BEGIN
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id FOR NO KEY UPDATE;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'checklist_result_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  SELECT * INTO s FROM checklist_step WHERE id = NEW.step_id;
  IF NOT FOUND OR s.work_order_id <> NEW.work_order_id THEN
    RAISE EXCEPTION 'checklist_result_invalid';
  END IF;
  IF s.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'checklist_step_removed';
  END IF;
  IF (s.kind = 'pass_fail' AND NEW.outcome IS NULL)
     OR (s.kind = 'reading' AND NEW.reading IS NULL)
     OR (s.kind = 'note' AND NEW.note IS NULL) THEN
    RAISE EXCEPTION 'checklist_result_invalid';
  END IF;
  NEW.recorded_at := least(coalesce(NEW.recorded_at, clock_timestamp()), clock_timestamp());
  NEW.recorded_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_checklist_result_rules BEFORE INSERT ON checklist_result
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_result_rules();

-- Every writer of a sign-off: once per work order, on a checklist with steps
-- and no blank required step, never on Closed or Cancelled work.
CREATE FUNCTION hum_checklist_signoff_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
  signer text;
BEGIN
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id FOR NO KEY UPDATE;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'checklist_result_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF EXISTS (SELECT 1 FROM checklist_signoff o WHERE o.work_order_id = NEW.work_order_id) THEN
    RAISE EXCEPTION 'checklist_signed_off';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM checklist_step s
                 WHERE s.work_order_id = NEW.work_order_id AND s.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'checklist_empty';
  END IF;
  IF hum_checklist_blank_required(NEW.work_order_id) THEN
    RAISE EXCEPTION 'checklist_incomplete';
  END IF;
  IF EXISTS (SELECT 1 FROM checklist_step s
             WHERE s.work_order_id = NEW.work_order_id
               AND s.deleted_at IS NULL AND s.required) THEN
    SELECT first_result.created_by INTO signer
    FROM checklist_step s
    CROSS JOIN LATERAL (
      SELECT r.created_by, r.sync_seq FROM checklist_result r
      WHERE r.step_id = s.id ORDER BY r.sync_seq LIMIT 1
    ) first_result
    WHERE s.work_order_id = NEW.work_order_id
      AND s.deleted_at IS NULL AND s.required
    ORDER BY first_result.sync_seq DESC LIMIT 1;
  ELSE
    SELECT r.created_by INTO signer FROM checklist_result r
    WHERE r.work_order_id = NEW.work_order_id
    ORDER BY r.sync_seq DESC LIMIT 1;
  END IF;
  IF signer IS NULL THEN
    RAISE EXCEPTION 'checklist_incomplete';
  END IF;
  IF signer IS DISTINCT FROM hum_current_actor() THEN
    RAISE EXCEPTION 'checklist_signer_required';
  END IF;
  NEW.signed_at := least(coalesce(NEW.signed_at, clock_timestamp()), clock_timestamp());
  NEW.signed_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_checklist_signoff_rules BEFORE INSERT ON checklist_signoff
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_signoff_rules();

-- Results and sign-offs are in the audit trail like any record's create.
CREATE FUNCTION hum_checklist_add_only_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                           before_value, after_value, sync_seq, created_at, created_by)
  SELECT s.organisation_id, NEW.site_id, TG_TABLE_NAME, NEW.id, 'create', NULL,
         to_jsonb(NEW), NEW.sync_seq, NEW.created_at, NEW.created_by
  FROM site s WHERE s.id = NEW.site_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_checklist_result_audit AFTER INSERT ON checklist_result
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();
CREATE TRIGGER hum_checklist_signoff_audit AFTER INSERT ON checklist_signoff
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();

-- A template's steps: the same shape and rules as a work order's steps,
-- in order, with no ids or positions.
CREATE FUNCTION hum_checklist_template_steps_ok(steps jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  ws text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
  IF jsonb_typeof(steps) IS DISTINCT FROM 'array'
     OR jsonb_array_length(steps) NOT BETWEEN 1 AND 200 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(steps) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
          IS DISTINCT FROM ARRAY['kind', 'reading_max', 'reading_min', 'reading_unit',
                                 'required', 'section', 'title']
       OR jsonb_typeof(item -> 'section') IS DISTINCT FROM 'string'
       OR item ->> 'section' <> btrim(item ->> 'section', ws)
       OR length(item ->> 'section') > 120
       OR jsonb_typeof(item -> 'title') IS DISTINCT FROM 'string'
       OR item ->> 'title' <> btrim(item ->> 'title', ws)
       OR length(item ->> 'title') NOT BETWEEN 1 AND 200
       OR item ->> 'kind' IS NULL
       OR item ->> 'kind' NOT IN ('pass_fail', 'reading', 'note')
       OR jsonb_typeof(item -> 'required') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(item -> 'reading_min') NOT IN ('number', 'null')
       OR jsonb_typeof(item -> 'reading_max') NOT IN ('number', 'null')
       OR jsonb_typeof(item -> 'reading_unit') NOT IN ('string', 'null') THEN
      RETURN false;
    END IF;
    IF item ->> 'kind' <> 'reading' AND (jsonb_typeof(item -> 'reading_min') <> 'null'
        OR jsonb_typeof(item -> 'reading_max') <> 'null'
        OR jsonb_typeof(item -> 'reading_unit') <> 'null') THEN
      RETURN false;
    END IF;
    IF jsonb_typeof(item -> 'reading_unit') = 'string'
       AND (item ->> 'reading_unit' <> btrim(item ->> 'reading_unit', ws)
            OR length(item ->> 'reading_unit') NOT BETWEEN 1 AND 20) THEN
      RETURN false;
    END IF;
    IF (jsonb_typeof(item -> 'reading_min') = 'number'
        AND (item ->> 'reading_min')::numeric NOT BETWEEN -1e12 AND 1e12)
       OR (jsonb_typeof(item -> 'reading_max') = 'number'
        AND (item ->> 'reading_max')::numeric NOT BETWEEN -1e12 AND 1e12)
       OR (jsonb_typeof(item -> 'reading_min') = 'number'
        AND jsonb_typeof(item -> 'reading_max') = 'number'
        AND (item ->> 'reading_min')::numeric > (item ->> 'reading_max')::numeric) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE TABLE checklist_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 120
  ),
  steps jsonb NOT NULL CHECK (hum_checklist_template_steps_ok(steps)),
  -- The work order it was saved from, if any.
  source_work_order_id uuid REFERENCES work_order (id),
  -- Retired, never removed: it leaves the list of templates to apply.
  retired_at timestamptz,
  retired_by text,
  CHECK ((retired_at IS NULL) = (retired_by IS NULL)),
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
CREATE INDEX checklist_template_site_sync_idx ON checklist_template (site_id, sync_seq);
CREATE UNIQUE INDEX checklist_template_name_once ON checklist_template (site_id, lower(name))
  WHERE retired_at IS NULL;

CREATE FUNCTION hum_checklist_template_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
      OR NEW.source_work_order_id IS DISTINCT FROM OLD.source_work_order_id
      OR NEW.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'checklist_template_kept';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'checklist_template_kept';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.source_work_order_id IS NOT NULL THEN
    SELECT * INTO w FROM work_order WHERE id = NEW.source_work_order_id;
    IF NOT FOUND OR w.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'checklist_step_invalid';
    END IF;
  END IF;
  IF NEW.retired_at IS NULL THEN
    NEW.retired_by := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.retired_at IS NULL THEN
    NEW.retired_at := clock_timestamp();
    NEW.retired_by := hum_current_actor();
  ELSE
    NEW.retired_at := OLD.retired_at;
    NEW.retired_by := OLD.retired_by;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_checklist_template_rules BEFORE INSERT OR UPDATE ON checklist_template
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_template_rules();
SELECT hum_attach_record_table('checklist_template');

ALTER TABLE checklist_step ADD CONSTRAINT checklist_step_from_template_fkey
  FOREIGN KEY (from_template_id) REFERENCES checklist_template (id);

-- A follow-up raised from a step (WO rule 22, #170's link): the step is on
-- the work order it follows up, and the link never changes.
ALTER TABLE work_order
  ADD COLUMN follow_up_step_id uuid REFERENCES checklist_step (id),
  ADD CONSTRAINT work_order_follow_up_step_needs_source
    CHECK (follow_up_step_id IS NULL OR follow_up_of IS NOT NULL);

CREATE OR REPLACE FUNCTION hum_work_order_follow_up_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.follow_up_of IS DISTINCT FROM OLD.follow_up_of
       OR NEW.follow_up_step_id IS DISTINCT FROM OLD.follow_up_step_id THEN
      RAISE EXCEPTION 'work_order_follow_up_fixed';
    END IF;
  ELSE
    IF NEW.follow_up_of IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM work_order source
      WHERE source.id = NEW.follow_up_of AND source.site_id = NEW.site_id
        AND source.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'work_order_follow_up_missing';
    END IF;
    IF NEW.follow_up_step_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM checklist_step s
      WHERE s.id = NEW.follow_up_step_id AND s.work_order_id = NEW.follow_up_of
        AND s.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'work_order_follow_up_missing';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER hum_c_work_order_follow_up_rules ON work_order;
CREATE TRIGGER hum_c_work_order_follow_up_rules
  BEFORE INSERT OR UPDATE OF follow_up_of, follow_up_step_id ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_follow_up_rules();

-- A result after the sign-off is late (WO rule 22): it waits in the review queue.
ALTER TABLE sync_conflict DROP CONSTRAINT sync_conflict_late_reason_check;
ALTER TABLE sync_conflict ADD CONSTRAINT sync_conflict_late_reason_check
  CHECK (late_reason IN ('retired', 'access_ended', 'closed', 'cancelled', 'signed_off'));

-- Complete and Close also wait for every required step (WO rule 22),
-- whatever the close-out fields; `closeOutMissing` is the same rule.
CREATE OR REPLACE FUNCTION hum_closeout_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  required text[] := ARRAY(SELECT jsonb_array_elements_text(
    hum_closeout_rules_at(w.site_id) -> w.work_type -> 'required'));
  c work_order_closeout%ROWTYPE;
BEGIN
  SELECT * INTO c FROM work_order_closeout WHERE id = w.id;
  IF hum_checklist_blank_required(w.id)
     OR ('problem' = ANY (required) AND c.problem IS NULL)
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
