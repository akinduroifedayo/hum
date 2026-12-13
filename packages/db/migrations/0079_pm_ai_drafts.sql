-- PMs drafted by Hum's AI (#525; PM rule 14, AI rules 1 to 6 and 10).
--
-- Hum drafts a PM from a technical document on an asset or its type, or from
-- a planner's own words. The draft is its own record, written by `system:ai`,
-- and never a PM: a person approves it and the normal PM save makes the PM,
-- or a person rejects it. Every decision on a field is one add-only row with
-- who decided, Hum's value and the saved one (AI rule 6).
--
-- Hum never writes a safety step (AI rule 5). A PM can instead link an
-- approved safety procedure another PM at the site owns: the same document,
-- word for word, always at its latest approved version.

CREATE TABLE pm_ai_draft (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  asset_id uuid NOT NULL REFERENCES asset (id),
  -- What it was drafted from: one document version, or the planner's words.
  source_version_id uuid REFERENCES document_version (id),
  description text CHECK (length(btrim(description)) BETWEEN 1 AND 4000),
  -- The start the planner chose before drafting. Hum never proposes one.
  start_on date,
  language text NOT NULL CHECK (language ~ '^[a-z]{2,3}$'),
  -- `PmDraftProposal` in `@hum/session`.
  proposal jsonb NOT NULL CHECK (jsonb_typeof(proposal -> 'fields') = 'array'),
  -- The text of each cited page as Hum read it, so the evidence stays.
  cited_pages jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(cited_pages) = 'array'),
  pages_read integer CHECK (pages_read > 0),
  pages_total integer CHECK (pages_total >= pages_read),
  -- The approved safety procedure Hum offers to link.
  procedure_id uuid REFERENCES document (id),
  requested_by uuid NOT NULL REFERENCES person (id),
  requested_by_name text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT 'ready' CHECK (state IN ('ready', 'approved', 'rejected')),
  pm_id uuid UNIQUE REFERENCES pm (id),
  decided_by text,
  decided_by_name text,
  decided_at timestamptz,
  reject_reason text CHECK (length(btrim(reject_reason)) BETWEEN 1 AND 500),
  CHECK (num_nonnulls(source_version_id, description) = 1),
  CHECK ((source_version_id IS NULL) = (pages_read IS NULL)
     AND (source_version_id IS NULL) = (pages_total IS NULL)),
  CHECK ((state = 'approved') = (pm_id IS NOT NULL)),
  CHECK ((state = 'rejected') = (reject_reason IS NOT NULL)),
  CHECK (num_nulls(decided_by, decided_by_name, decided_at)
         = CASE WHEN state = 'ready' THEN 3 ELSE 0 END),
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
CREATE INDEX pm_ai_draft_site_idx ON pm_ai_draft (site_id, state, created_at DESC);

-- A signed-in person: 0056's check, and not an outside agent (AI rule 2).
CREATE FUNCTION hum_signed_in_person(actor text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT hum_actor_is_person(actor) AND NOT hum_is_agent(actor)
$$;

-- Only Hum drafts, and only a person decides, once.
CREATE FUNCTION hum_pm_ai_draft_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  a asset%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF actor <> 'system:ai' OR NEW.state <> 'ready' THEN
      RAISE EXCEPTION 'pm_draft_kept';
    END IF;
    SELECT * INTO a FROM asset WHERE id = NEW.asset_id AND deleted_at IS NULL;
    IF NOT FOUND OR a.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'pm_draft_invalid';
    END IF;
    IF NEW.source_version_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM document_version v JOIN document d ON d.id = v.document_id
      WHERE v.id = NEW.source_version_id AND v.verified_at IS NOT NULL
        AND d.kind = 'technical' AND d.archived_at IS NULL AND d.deleted_at IS NULL
        AND (d.asset_id = a.id OR d.asset_type_id = a.asset_type_id)) THEN
      RAISE EXCEPTION 'pm_draft_invalid';
    END IF;
    NEW.requested_by_name := hum_actor_name(NEW.requested_by::text);
    RETURN NEW;
  END IF;

  IF NOT hum_signed_in_person(actor) THEN
    RAISE EXCEPTION 'pm_draft_needs_person';
  END IF;
  IF OLD.state <> 'ready' THEN
    RAISE EXCEPTION 'pm_draft_decided';
  END IF;
  IF NEW.state = 'ready' OR NEW.deleted_at IS NOT NULL
     OR (NEW.site_id, NEW.asset_id, NEW.source_version_id, NEW.description, NEW.start_on, NEW.language,
         NEW.proposal, NEW.cited_pages, NEW.pages_read, NEW.pages_total, NEW.procedure_id,
         NEW.requested_by, NEW.requested_by_name)
        IS DISTINCT FROM
        (OLD.site_id, OLD.asset_id, OLD.source_version_id, OLD.description, OLD.start_on, OLD.language,
         OLD.proposal, OLD.cited_pages, OLD.pages_read, OLD.pages_total, OLD.procedure_id,
         OLD.requested_by, OLD.requested_by_name) THEN
    RAISE EXCEPTION 'pm_draft_kept';
  END IF;
  IF NEW.pm_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pm p WHERE p.id = NEW.pm_id AND p.site_id = NEW.site_id
      AND p.asset_id = NEW.asset_id) THEN
    RAISE EXCEPTION 'pm_draft_invalid';
  END IF;
  NEW.decided_by := actor;
  NEW.decided_by_name := hum_actor_name(actor);
  NEW.decided_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_ai_draft_rules BEFORE INSERT OR UPDATE ON pm_ai_draft
  FOR EACH ROW EXECUTE FUNCTION hum_pm_ai_draft_rules();
SELECT hum_attach_record_table('pm_ai_draft');

-- One decision on one field. The last on a field stands, and `undone` puts
-- Hum's value and its AI mark back; `seq` is also the
-- draft's revision, so two people deciding at once can't miss each other.
CREATE TABLE pm_ai_field (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  draft_id uuid NOT NULL REFERENCES pm_ai_draft (id),
  seq integer NOT NULL DEFAULT 0,
  field text NOT NULL CHECK (field ~ '^(title|mode|interval_days|lead_days|estimated_hours|urgency|(checklist|parts)[.][1-9][0-9]{0,2})$'),
  decision text NOT NULL CHECK (decision IN ('confirmed', 'edited', 'cleared', 'undone')),
  -- What Hum drafted; null when it found no support and a person filled it.
  ai_value jsonb,
  -- The page or words it rests on, as `PmDraftSource`.
  source jsonb,
  saved_value jsonb,
  decided_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT '',
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  UNIQUE (draft_id, seq),
  CHECK ((decision IN ('cleared', 'undone')) = (saved_value IS NULL)),
  CHECK (decision <> 'confirmed' OR (ai_value IS NOT NULL AND saved_value = ai_value))
);

CREATE FUNCTION hum_pm_ai_field_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  d pm_ai_draft%ROWTYPE;
BEGIN
  IF NOT hum_signed_in_person(actor) THEN
    RAISE EXCEPTION 'pm_draft_needs_person';
  END IF;
  SELECT * INTO d FROM pm_ai_draft WHERE id = NEW.draft_id FOR UPDATE;
  IF NOT FOUND OR d.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'pm_draft_invalid';
  END IF;
  IF d.state <> 'ready' THEN
    RAISE EXCEPTION 'pm_draft_decided';
  END IF;
  NEW.seq := 1 + coalesce((SELECT max(f.seq) FROM pm_ai_field f WHERE f.draft_id = d.id), 0);
  NEW.ai_value := NULL;
  NEW.source := NULL;
  SELECT nullif(f -> 'value', 'null'::jsonb), nullif(f -> 'source', 'null'::jsonb)
    INTO NEW.ai_value, NEW.source
    FROM jsonb_array_elements(d.proposal -> 'fields') f
    WHERE f ->> 'key' = NEW.field;
  NEW.saved_value := nullif(NEW.saved_value, 'null'::jsonb);
  NEW.decided_by_name := hum_actor_name(actor);
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_ai_field_rules BEFORE INSERT ON pm_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_pm_ai_field_rules();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON pm_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON pm_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON pm_ai_field
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_pm_ai_field_audit AFTER INSERT ON pm_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();

-- Whose Activity a draft's decisions belong to: the PM it became, else its asset.
CREATE FUNCTION hum_pm_ai_draft_subject(draft uuid, OUT kind text, OUT id uuid)
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d.pm_id IS NULL THEN 'asset' ELSE 'pm' END, coalesce(d.pm_id, d.asset_id)
  FROM pm_ai_draft d WHERE d.id = draft
$$;

-- A safety procedure a PM links. Its words stay the owning PM's to change.
CREATE TABLE pm_procedure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  pm_id uuid NOT NULL,
  document_id uuid NOT NULL REFERENCES document (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  -- Checked at commit: an approved draft links its procedure before the PM is
  -- saved, so the PM's first version already carries it.
  FOREIGN KEY (site_id, pm_id) REFERENCES pm (site_id, id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX pm_procedure_one_idx ON pm_procedure (pm_id, document_id)
  WHERE deleted_at IS NULL;
CREATE INDEX pm_procedure_document_idx ON pm_procedure (document_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_pm_links_procedure(pm uuid, document uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM pm_procedure l
                 WHERE l.pm_id = $1 AND l.document_id = $2 AND l.deleted_at IS NULL)
$$;

CREATE FUNCTION hum_pm_procedure_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT hum_signed_in_person(hum_current_actor()) THEN
    RAISE EXCEPTION 'pm_procedure_needs_person';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.pm_id, NEW.document_id)
       IS DISTINCT FROM (OLD.site_id, OLD.pm_id, OLD.document_id)
       OR OLD.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'pm_procedure_fixed';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM document d
    WHERE d.id = NEW.document_id AND d.safety AND d.pm_id <> NEW.pm_id
      AND d.site_id = NEW.site_id
      AND d.archived_at IS NULL AND d.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM document_version v
                  WHERE v.document_id = d.id AND v.approved_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'pm_procedure_unapproved';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_procedure_rules BEFORE INSERT OR UPDATE ON pm_procedure
  FOR EACH ROW EXECUTE FUNCTION hum_pm_procedure_rules();
SELECT hum_attach_record_table('pm_procedure');

-- 0064's snapshot, with the procedures the PM links among its instructions.
CREATE OR REPLACE FUNCTION hum_pm_snapshot(target uuid) RETURNS jsonb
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
      WHERE (d.pm_id = p.id OR hum_pm_links_procedure(p.id, d.id))
        AND d.archived_at IS NULL AND d.deleted_at IS NULL), '[]'::jsonb))
  FROM pm p WHERE p.id = target
$$;

CREATE FUNCTION hum_pm_version_of_procedure() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM hum_pm_record_version(NEW.pm_id);
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_z_pm_version AFTER INSERT OR UPDATE ON pm_procedure
  FOR EACH ROW EXECUTE FUNCTION hum_pm_version_of_procedure();

-- 0064's, for every PM that carries the document: its owner and those that
-- link it, in one order so two changes can't wait on each other.
CREATE OR REPLACE FUNCTION hum_pm_version_of_document() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  doc uuid := CASE WHEN TG_TABLE_NAME = 'document' THEN NEW.id
                   ELSE (to_jsonb(NEW) ->> 'document_id')::uuid END;
  carrier uuid;
BEGIN
  FOR carrier IN
    SELECT d.pm_id FROM document d WHERE d.id = doc AND d.pm_id IS NOT NULL
    UNION
    SELECT l.pm_id FROM pm_procedure l WHERE l.document_id = doc AND l.deleted_at IS NULL
    ORDER BY 1
  LOOP
    PERFORM hum_pm_record_version(carrier);
  END LOOP;
  RETURN NULL;
END;
$$;

-- 0064's version rules, with a work order's copy also taken from a procedure
-- its PM links.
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
        AND (sd.pm_id = w.pm_id OR hum_pm_links_procedure(w.pm_id, sd.id))
        AND sd.safety = doc.safety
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
