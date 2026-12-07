-- Work instructions on a work order, the version a work order is issued
-- with, safety approval and Keep on phones (#173, Doc rules 1, 2, 5, 6 and
-- 7, AI rule 5). An instruction is a document whose owner is a work order;
-- a work order owns only instructions. Its first verified version (for a
-- safety procedure, its first approved one) is the version the work order
-- is issued with, and only a Planner's "Use vN" moves it, before work
-- starts.

ALTER TABLE document
  ADD COLUMN work_order_id uuid REFERENCES work_order (id),
  ADD COLUMN safety boolean NOT NULL DEFAULT false,
  ADD COLUMN issued_version_id uuid REFERENCES document_version (id),
  ADD COLUMN keep_on_phones boolean NOT NULL DEFAULT false;

ALTER TABLE document
  DROP CONSTRAINT document_one_owner,
  ADD CONSTRAINT document_one_owner
    CHECK (num_nonnulls(asset_id, location_id, asset_type_id, work_order_id) = 1),
  DROP CONSTRAINT document_kind_check,
  ADD CONSTRAINT document_kind_check CHECK (kind IN ('technical', 'instruction')),
  ADD CONSTRAINT document_instruction_owner
    CHECK ((kind = 'instruction') = (work_order_id IS NOT NULL)),
  ADD CONSTRAINT document_safety CHECK (NOT safety OR kind = 'instruction'),
  ADD CONSTRAINT document_issued CHECK (issued_version_id IS NULL OR kind = 'instruction'),
  ADD CONSTRAINT document_keep_on_phones CHECK (NOT keep_on_phones OR kind = 'technical');

CREATE INDEX document_work_order_idx ON document (work_order_id) WHERE work_order_id IS NOT NULL;

ALTER TABLE document_version
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN approved_by text,
  ADD COLUMN approved_by_name text,
  ADD COLUMN approved_role text,
  ADD CONSTRAINT document_version_approved
    CHECK (num_nulls(approved_at, approved_by, approved_by_name, approved_role) IN (0, 4));

-- Work has started once the work order has ever been In progress: moving it
-- back to Scheduled doesn't undo that, and a hold taken before it started
-- (from Approved, Planned or Scheduled) doesn't count.
CREATE FUNCTION hum_work_order_started(work_order uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM work_order w WHERE w.id = $1
                 AND w.status IN ('in_progress', 'complete', 'closed'))
      OR EXISTS (SELECT 1 FROM work_order_event e
                 WHERE e.work_order_id = $1 AND e.to_status = 'in_progress')
$$;

-- 0025's rules, with a work order as an owner, the safety mark fixed like
-- the kind, and the issued version moved only to a verified (for safety,
-- approved) version of the same document, never cleared, and once set only
-- before work starts on a work order that isn't Cancelled.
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
      NEW.asset_type_id, NEW.work_order_id, NEW.kind, NEW.safety)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.asset_id, OLD.location_id,
      OLD.asset_type_id, OLD.work_order_id, OLD.kind, OLD.safety)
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
    IF OLD.issued_version_id IS NOT NULL THEN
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

-- 0025's version rules, with approval: once, never undone, only of a
-- verified version of a live safety procedure, only by a person acting as
-- a Supervisor, Manager or Admin (Doc rule 6, AI rule 5). Who, when and in
-- which role are stamped from the actor whatever the writer sent.
CREATE OR REPLACE FUNCTION hum_document_version_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  doc document%ROWTYPE;
  parts record;
  actor text;
  role text := nullif(current_setting('hum.actor_role', true), '');
  source text := coalesce(nullif(current_setting('hum.source', true), ''), 'person');
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO doc FROM document WHERE id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'document_unknown';
    END IF;
    IF doc.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'document_archived';
    END IF;
    IF NEW.byte_size > hum_document_max_bytes(doc.site_id, doc.organisation_id) THEN
      RAISE EXCEPTION 'file_too_large';
    END IF;
    NEW.organisation_id := doc.organisation_id;
    NEW.site_id := doc.site_id;
    NEW.number := NULL;
    NEW.verified_at := NULL;
    NEW.deleted_at := NULL;
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
    NEW.approved_by_name := NULL;
    NEW.approved_role := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.organisation_id, NEW.site_id, NEW.document_id, NEW.file_name, NEW.mime_type,
      NEW.byte_size, NEW.part_size, NEW.part_count, NEW.digest, NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.document_id, OLD.file_name, OLD.mime_type,
      OLD.byte_size, OLD.part_size, OLD.part_count, OLD.digest, OLD.deleted_at)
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
    IF source <> 'person'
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

-- Doc rule 5: an instruction is issued with its first verified version, a
-- safety procedure with its first approved one, in the transaction that
-- verified or approved it. A later version never moves it.
CREATE FUNCTION hum_document_version_issues() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE document d SET issued_version_id = NEW.id
  WHERE d.id = NEW.document_id AND d.kind = 'instruction' AND d.issued_version_id IS NULL
    AND CASE WHEN d.safety THEN NEW.approved_at IS NOT NULL ELSE NEW.verified_at IS NOT NULL END;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_z_document_version_issues AFTER UPDATE OF verified_at, approved_at ON document_version
  FOR EACH ROW WHEN ((OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL)
                     OR (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL))
  EXECUTE FUNCTION hum_document_version_issues();

-- An instruction's entries belong to its work order's Activity.
CREATE OR REPLACE FUNCTION hum_document_owner(doc uuid, OUT kind text, OUT id uuid)
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d.asset_id IS NOT NULL THEN 'asset'
              WHEN d.location_id IS NOT NULL THEN 'location'
              WHEN d.work_order_id IS NOT NULL THEN 'work_order'
              ELSE 'asset_type' END,
         coalesce(d.asset_id, d.location_id, d.work_order_id, d.asset_type_id)
  FROM document d WHERE d.id = doc
$$;
