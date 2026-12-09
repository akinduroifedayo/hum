-- What a PM carries (#521, PM rules 11 to 13): its checklist, planned
-- parts and work instructions, one immutable version for each change to
-- the PM, and the version each of its work orders was issued with. A
-- generated work order gets copies of the version's checklist, parts and
-- instructions. A Planner may move the PM's one open work order to the
-- latest version only before work on it has ever started.

-- A planned parts list: up to 100 named parts, each with a quantity above
-- zero, to three decimal places (close-out's parts rule, WO rule 11).
CREATE FUNCTION hum_planned_parts_ok(parts jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  ws text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
  IF jsonb_typeof(parts) IS DISTINCT FROM 'array' OR jsonb_array_length(parts) > 100 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(parts) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
          IS DISTINCT FROM ARRAY['name', 'quantity']
       OR jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
       OR item ->> 'name' <> btrim(item ->> 'name', ws)
       OR length(item ->> 'name') NOT BETWEEN 1 AND 200
       OR jsonb_typeof(item -> 'quantity') IS DISTINCT FROM 'number' THEN
      RETURN false;
    END IF;
    IF (item ->> 'quantity')::numeric NOT BETWEEN 0.001 AND 1000000
       OR (item ->> 'quantity')::numeric <> round((item ->> 'quantity')::numeric, 3) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

ALTER TABLE pm
  ADD COLUMN checklist jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (checklist = '[]'::jsonb OR hum_checklist_template_steps_ok(checklist)),
  ADD COLUMN parts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (hum_planned_parts_ok(parts));

-- One row per change to what the PM is and carries, numbered 1, 2, ... per
-- PM. The snapshot is the PM's definition, checklist, parts and each live
-- instruction with the version a work order would be issued with.
CREATE TABLE pm_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site(id),
  pm_id uuid NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  snapshot jsonb NOT NULL,
  created_by_name text NOT NULL,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (site_id, pm_id) REFERENCES pm(site_id, id),
  UNIQUE (pm_id, number)
);
CREATE INDEX pm_version_site_sync ON pm_version(site_id, sync_seq);
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON pm_version
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON pm_version
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON pm_version
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- A PM's work instructions are documents it owns, like a work order's.
ALTER TABLE document ADD COLUMN pm_id uuid REFERENCES pm (id);
ALTER TABLE document
  DROP CONSTRAINT document_one_owner,
  ADD CONSTRAINT document_one_owner
    CHECK (num_nonnulls(asset_id, location_id, asset_type_id, work_order_id, pm_id) = 1),
  DROP CONSTRAINT document_instruction_owner,
  ADD CONSTRAINT document_instruction_owner
    CHECK ((kind = 'instruction') = (work_order_id IS NOT NULL OR pm_id IS NOT NULL));
CREATE INDEX document_pm_idx ON document (pm_id) WHERE pm_id IS NOT NULL;

-- A work order's copy of a PM instruction's version: it shares the PM
-- version's stored parts, so no bytes are copied.
ALTER TABLE document_version ADD COLUMN copied_from_id uuid REFERENCES document_version (id);

ALTER TABLE work_order
  ADD COLUMN pm_version_id uuid REFERENCES pm_version (id),
  ADD COLUMN planned_parts jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (hum_planned_parts_ok(planned_parts));

ALTER TABLE checklist_step ADD COLUMN from_pm_version_id uuid REFERENCES pm_version (id);

CREATE FUNCTION hum_pm_snapshot(target uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'asset_id', p.asset_id, 'title', p.title, 'work_type', p.work_type,
    'sub_type_id', p.sub_type_id, 'mode', p.mode, 'interval_days', p.interval_days,
    'start_on', p.start_on, 'lead_days', p.lead_days, 'estimated_hours', p.estimated_hours,
    'default_crew_id', p.default_crew_id, 'urgency', p.urgency,
    'tolerance_share', p.tolerance_share, 'checklist', p.checklist, 'parts', p.parts,
    'instructions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'document_id', d.id, 'title', d.title, 'safety', d.safety,
               'version_id', v.id, 'number', v.number, 'file_name', v.file_name,
               'mime_type', v.mime_type, 'byte_size', v.byte_size,
               'approved_at', v.approved_at, 'approved_by_name', v.approved_by_name)
             ORDER BY lower(d.title), d.created_at, d.id)
      FROM document d
      CROSS JOIN LATERAL (
        SELECT x.* FROM document_version x
        WHERE x.document_id = d.id AND x.verified_at IS NOT NULL
          AND (NOT d.safety OR x.approved_at IS NOT NULL)
        ORDER BY x.number DESC LIMIT 1) v
      WHERE d.pm_id = p.id AND d.archived_at IS NULL AND d.deleted_at IS NULL), '[]'::jsonb))
  FROM pm p WHERE p.id = target
$$;

-- Writes the PM's next version when what it carries differs from its
-- latest, as whoever made the change. One lock per PM orders the numbers.
CREATE FUNCTION hum_pm_record_version(target uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  snap jsonb;
  latest pm_version%ROWTYPE;
  pm_site uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('pm_version:' || target, 0));
  SELECT p.site_id INTO pm_site FROM pm p WHERE p.id = target;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  snap := hum_pm_snapshot(target);
  SELECT * INTO latest FROM pm_version v WHERE v.pm_id = target ORDER BY v.number DESC LIMIT 1;
  IF FOUND AND latest.snapshot = snap THEN
    RETURN;
  END IF;
  INSERT INTO pm_version (site_id, pm_id, number, snapshot, created_by_name)
  VALUES (pm_site, target, coalesce(latest.number, 0) + 1, snap,
          hum_actor_name(hum_current_actor()));
END;
$$;

CREATE FUNCTION hum_pm_version_of_pm() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM hum_pm_record_version(NEW.id);
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_z_pm_version AFTER INSERT OR UPDATE OF
    asset_id, title, work_type, sub_type_id, mode, interval_days, start_on, lead_days,
    estimated_hours, default_crew_id, urgency, tolerance_share, checklist, parts
  ON pm FOR EACH ROW EXECUTE FUNCTION hum_pm_version_of_pm();

CREATE FUNCTION hum_pm_version_of_document() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  owner uuid;
BEGIN
  IF TG_TABLE_NAME = 'document' THEN
    owner := NEW.pm_id;
  ELSE
    SELECT d.pm_id INTO owner FROM document d WHERE d.id = NEW.document_id;
  END IF;
  IF owner IS NOT NULL THEN
    PERFORM hum_pm_record_version(owner);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_z_pm_version AFTER UPDATE ON document
  FOR EACH ROW WHEN (NEW.pm_id IS NOT NULL)
  EXECUTE FUNCTION hum_pm_version_of_document();
CREATE TRIGGER hum_zz_pm_version AFTER UPDATE OF verified_at, approved_at ON document_version
  FOR EACH ROW EXECUTE FUNCTION hum_pm_version_of_document();

-- 0042's rules, with a PM as an instruction's owner.
CREATE OR REPLACE FUNCTION hum_document_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  owner_site uuid;
  owner_org uuid;
  owner_status text;
  target document_version%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.asset_id IS NOT NULL THEN
      SELECT a.site_id, s.organisation_id INTO owner_site, owner_org
      FROM asset a JOIN site s ON s.id = a.site_id
      WHERE a.id = NEW.asset_id AND a.deleted_at IS NULL FOR SHARE OF a;
    ELSIF NEW.location_id IS NOT NULL THEN
      SELECT l.site_id, s.organisation_id INTO owner_site, owner_org
      FROM location l JOIN site s ON s.id = l.site_id
      WHERE l.id = NEW.location_id AND l.deleted_at IS NULL FOR SHARE OF l;
    ELSIF NEW.work_order_id IS NOT NULL THEN
      SELECT w.site_id, s.organisation_id, w.status INTO owner_site, owner_org, owner_status
      FROM work_order w JOIN site s ON s.id = w.site_id
      WHERE w.id = NEW.work_order_id AND w.deleted_at IS NULL FOR SHARE OF w;
    ELSIF NEW.pm_id IS NOT NULL THEN
      SELECT p.site_id, s.organisation_id INTO owner_site, owner_org
      FROM pm p JOIN site s ON s.id = p.site_id
      WHERE p.id = NEW.pm_id AND p.deleted_at IS NULL FOR KEY SHARE OF p;
    ELSE
      SELECT NULL::uuid, t.organisation_id INTO owner_site, owner_org
      FROM asset_type t WHERE t.id = NEW.asset_type_id AND t.deleted_at IS NULL FOR SHARE;
    END IF;
    IF owner_org IS NULL OR owner_org <> NEW.organisation_id
       OR owner_site IS DISTINCT FROM NEW.site_id THEN
      RAISE EXCEPTION 'document_owner_missing';
    END IF;
    IF owner_status IN ('closed', 'cancelled') THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    NEW.archived_at := NULL;
    NEW.archived_by := NULL;
    NEW.deleted_at := NULL;
    NEW.issued_version_id := NULL;
    NEW.keep_on_phones := false;
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'document_kept';
  END IF;
  IF OLD.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'document_archived';
  END IF;
  IF (NEW.organisation_id, NEW.site_id, NEW.asset_id, NEW.location_id,
      NEW.asset_type_id, NEW.work_order_id, NEW.pm_id, NEW.kind, NEW.safety)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.asset_id, OLD.location_id,
      OLD.asset_type_id, OLD.work_order_id, OLD.pm_id, OLD.kind, OLD.safety)
     OR (OLD.issued_version_id IS NOT NULL AND NEW.issued_version_id IS NULL) THEN
    RAISE EXCEPTION 'document_fixed';
  END IF;
  IF NEW.keep_on_phones AND NEW.kind <> 'technical' THEN
    RAISE EXCEPTION 'document_not_technical';
  END IF;

  IF NEW.issued_version_id IS DISTINCT FROM OLD.issued_version_id THEN
    SELECT * INTO target FROM document_version v
    WHERE v.id = NEW.issued_version_id AND v.document_id = OLD.id AND v.verified_at IS NOT NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'document_version_unknown';
    END IF;
    IF OLD.safety AND target.approved_at IS NULL THEN
      RAISE EXCEPTION 'document_version_unapproved';
    END IF;
    IF OLD.issued_version_id IS NOT NULL AND OLD.work_order_id IS NOT NULL THEN
      SELECT w.status INTO owner_status FROM work_order w WHERE w.id = OLD.work_order_id FOR SHARE;
      IF owner_status = 'cancelled' THEN
        RAISE EXCEPTION 'work_order_locked';
      END IF;
      IF hum_work_order_started(OLD.work_order_id) THEN
        RAISE EXCEPTION 'work_order_started';
      END IF;
    END IF;
  END IF;

  IF NEW.archived_at IS NOT NULL THEN
    NEW.archived_at := clock_timestamp();
    NEW.archived_by := hum_current_actor();
  ELSE
    NEW.archived_by := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- 0042's version rules, with a work order's copy of its PM's instruction
-- version: verified and numbered on insert, with the source's file and
-- approval, from a verified (for safety, approved) version of an
-- instruction owned by the PM the work order came from.
CREATE OR REPLACE FUNCTION hum_document_version_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  doc document%ROWTYPE;
  source document_version%ROWTYPE;
  parts record;
  actor text;
  role text := nullif(current_setting('hum.actor_role', true), '');
  source_kind text := coalesce(nullif(current_setting('hum.source', true), ''), 'person');
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO doc FROM document WHERE id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'document_unknown';
    END IF;
    IF doc.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'document_archived';
    END IF;
    NEW.organisation_id := doc.organisation_id;
    NEW.site_id := doc.site_id;
    NEW.deleted_at := NULL;
    IF NEW.copied_from_id IS NOT NULL THEN
      SELECT v.* INTO source
      FROM document_version v
      JOIN document sd ON sd.id = v.document_id
      JOIN work_order w ON w.id = doc.work_order_id
      WHERE v.id = NEW.copied_from_id AND v.verified_at IS NOT NULL AND v.copied_from_id IS NULL
        AND sd.pm_id = w.pm_id AND sd.safety = doc.safety
        AND (NOT sd.safety OR v.approved_at IS NOT NULL)
      FOR SHARE OF v;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'document_version_unknown';
      END IF;
      PERFORM 1 FROM document WHERE id = NEW.document_id FOR UPDATE;
      NEW.file_name := source.file_name;
      NEW.mime_type := source.mime_type;
      NEW.byte_size := source.byte_size;
      NEW.part_size := source.part_size;
      NEW.part_count := source.part_count;
      NEW.digest := source.digest;
      NEW.verified_at := clock_timestamp();
      NEW.number := coalesce((SELECT max(v.number) FROM document_version v
                              WHERE v.document_id = NEW.document_id), 0) + 1;
      NEW.approved_at := source.approved_at;
      NEW.approved_by := source.approved_by;
      NEW.approved_by_name := source.approved_by_name;
      NEW.approved_role := source.approved_role;
      RETURN NEW;
    END IF;
    IF NEW.byte_size > hum_document_max_bytes(doc.site_id, doc.organisation_id) THEN
      RAISE EXCEPTION 'file_too_large';
    END IF;
    NEW.number := NULL;
    NEW.verified_at := NULL;
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
    NEW.approved_by_name := NULL;
    NEW.approved_role := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.organisation_id, NEW.site_id, NEW.document_id, NEW.file_name, NEW.mime_type,
      NEW.byte_size, NEW.part_size, NEW.part_count, NEW.digest, NEW.deleted_at,
      NEW.copied_from_id)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.document_id, OLD.file_name, OLD.mime_type,
      OLD.byte_size, OLD.part_size, OLD.part_count, OLD.digest, OLD.deleted_at,
      OLD.copied_from_id)
     OR (OLD.verified_at IS NOT NULL
         AND (NEW.verified_at, NEW.number) IS DISTINCT FROM (OLD.verified_at, OLD.number))
     OR (OLD.verified_at IS NULL AND NEW.verified_at IS NULL AND NEW.number IS NOT NULL)
     OR (OLD.approved_at IS NOT NULL
         AND (NEW.approved_at, NEW.approved_by, NEW.approved_by_name, NEW.approved_role)
             IS DISTINCT FROM
             (OLD.approved_at, OLD.approved_by, OLD.approved_by_name, OLD.approved_role)) THEN
    RAISE EXCEPTION 'document_version_fixed';
  END IF;

  IF OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL THEN
    IF hum_current_actor() <> OLD.created_by THEN
      RAISE EXCEPTION 'document_version_fixed';
    END IF;
    SELECT * INTO doc FROM document WHERE id = OLD.document_id FOR UPDATE;
    IF doc.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'document_archived';
    END IF;
    SELECT count(*) AS n, coalesce(sum(p.byte_size), 0) AS bytes,
           encode(sha256(coalesce(string_agg(decode(p.sha256, 'hex'), ''::bytea
                                             ORDER BY p.part_index), ''::bytea)), 'hex') AS digest
      INTO parts FROM document_part p WHERE p.version_id = OLD.id;
    IF parts.n <> OLD.part_count OR parts.bytes <> OLD.byte_size THEN
      RAISE EXCEPTION 'document_parts_missing';
    END IF;
    IF parts.digest <> OLD.digest THEN
      RAISE EXCEPTION 'document_digest_mismatch';
    END IF;
    NEW.number := coalesce((SELECT max(v.number) FROM document_version v
                            WHERE v.document_id = OLD.document_id), 0) + 1;
  END IF;

  IF OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL THEN
    SELECT * INTO doc FROM document WHERE id = OLD.document_id FOR UPDATE;
    IF NOT doc.safety THEN
      RAISE EXCEPTION 'document_not_safety';
    END IF;
    IF doc.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'document_archived';
    END IF;
    IF OLD.verified_at IS NULL THEN
      RAISE EXCEPTION 'document_version_unverified';
    END IF;
    actor := hum_current_actor();
    IF source_kind <> 'person'
       OR actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR NOT EXISTS (SELECT 1 FROM person p WHERE p.id = actor::uuid) THEN
      RAISE EXCEPTION 'document_approval_needs_person';
    END IF;
    IF role IS NULL OR role NOT IN ('Supervisor', 'Manager', 'Admin') THEN
      RAISE EXCEPTION 'document_approval_role_refused';
    END IF;
    NEW.approved_at := clock_timestamp();
    NEW.approved_by := actor;
    NEW.approved_by_name := hum_actor_name(actor);
    NEW.approved_role := role;
  ELSIF OLD.approved_at IS NULL THEN
    NEW.approved_by := NULL;
    NEW.approved_by_name := NULL;
    NEW.approved_role := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- A copy is issued in the transaction that makes it, like a first version.
CREATE TRIGGER hum_z_document_version_copy_issues AFTER INSERT ON document_version
  FOR EACH ROW WHEN (NEW.copied_from_id IS NOT NULL)
  EXECUTE FUNCTION hum_document_version_issues();

CREATE OR REPLACE FUNCTION hum_document_owner(doc uuid, OUT kind text, OUT id uuid)
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d.asset_id IS NOT NULL THEN 'asset'
              WHEN d.location_id IS NOT NULL THEN 'location'
              WHEN d.work_order_id IS NOT NULL THEN 'work_order'
              WHEN d.pm_id IS NOT NULL THEN 'pm'
              ELSE 'asset_type' END,
         coalesce(d.asset_id, d.location_id, d.work_order_id, d.pm_id, d.asset_type_id)
  FROM document d WHERE d.id = doc
$$;

-- A step copied from a PM version names a version of its work order's PM,
-- and keeps it.
CREATE FUNCTION hum_checklist_step_pm_origin() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.from_pm_version_id IS DISTINCT FROM OLD.from_pm_version_id THEN
      RAISE EXCEPTION 'checklist_step_invalid';
    END IF;
  ELSIF NEW.from_pm_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pm_version v JOIN work_order w ON w.pm_id = v.pm_id
    WHERE v.id = NEW.from_pm_version_id AND w.id = NEW.work_order_id) THEN
    RAISE EXCEPTION 'checklist_step_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_checklist_step_pm_origin BEFORE INSERT OR UPDATE ON checklist_step
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_step_pm_origin();

-- 0063's origin stamp, with the PM version link. The version and planned
-- parts are set on create; afterwards only applying a newer version moves
-- them (`hum.pm_apply` names the work order), never once work has started.
CREATE OR REPLACE FUNCTION hum_work_order_pm_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  applying boolean := TG_OP = 'UPDATE'
    AND coalesce(current_setting('hum.pm_apply', true), '') = NEW.id::text;
BEGIN
  IF TG_OP = 'UPDATE' AND
    (NEW.pm_id, NEW.pm_cycle_index, NEW.pm_due_on, NEW.pm_tolerance_days)
    IS DISTINCT FROM
    (OLD.pm_id, OLD.pm_cycle_index, OLD.pm_due_on, OLD.pm_tolerance_days)
  THEN
    RAISE EXCEPTION 'work_order_pm_origin_fixed';
  END IF;
  IF TG_OP = 'UPDATE' AND
    (NEW.pm_version, NEW.pm_version_id, NEW.planned_parts)
    IS DISTINCT FROM (OLD.pm_version, OLD.pm_version_id, OLD.planned_parts)
  THEN
    IF NOT applying OR OLD.pm_id IS NULL THEN
      RAISE EXCEPTION 'work_order_pm_origin_fixed';
    END IF;
    IF OLD.status IN ('closed', 'cancelled') THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    IF hum_work_order_started(OLD.id) THEN
      RAISE EXCEPTION 'work_order_started';
    END IF;
  END IF;
  IF NEW.pm_id IS NOT NULL THEN
    IF NEW.work_type <> 'preventive' THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW.pm_version_id IS DISTINCT FROM OLD.pm_version_id)
       AND NOT EXISTS (SELECT 1 FROM pm_version v WHERE v.id = NEW.pm_version_id
                       AND v.pm_id = NEW.pm_id AND v.number = NEW.pm_version) THEN
      RAISE EXCEPTION 'work_order_pm_origin_fixed';
    END IF;
    NEW.pm_cycle_ended := (TG_OP = 'UPDATE' AND OLD.pm_cycle_ended)
      OR NEW.status IN ('complete', 'closed', 'cancelled');
  END IF;
  RETURN NEW;
END;
$$;

-- Existing PMs start at version 1, and their work orders are on it.
SELECT set_config('hum.actor', 'system:migration', true);
SELECT hum_pm_record_version(p.id) FROM pm p;

ALTER TABLE work_order DISABLE TRIGGER USER;
UPDATE work_order w
SET pm_version = v.number, pm_version_id = v.id,
    sync_seq = nextval('hum_sync_seq'), sync_txid = pg_current_xact_id()
FROM pm_version v
WHERE v.pm_id = w.pm_id AND v.number = 1;
ALTER TABLE work_order ENABLE TRIGGER USER;

ALTER TABLE work_order
  ADD CONSTRAINT work_order_pm_version_link CHECK ((pm_id IS NULL) = (pm_version_id IS NULL));
