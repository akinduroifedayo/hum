-- Compatible spare parts on assets and asset types, plus technical documents
-- on parts (#1104, Parts 11, Assets 4, Documents 2–10).
--
-- - `asset_part` links a site's asset to a part visible at that site (shared
--   or local to the same site).
-- - `asset_type_part` links an organisation-wide asset type to a shared part
--   (`part.site_id IS NULL`), so every asset of that type inherits it without
--   leaking local parts across sites.
-- - `document.part_id` lets technical documents attach to a part (local parts
--   carry their site_id; shared parts carry site_id IS NULL).

CREATE TABLE asset_part (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  asset_id uuid NOT NULL REFERENCES asset (id),
  part_id uuid NOT NULL REFERENCES part (id),
  notes text CHECK (
    notes IS NULL
    OR (notes = btrim(notes) AND length(notes) BETWEEN 1 AND 500)
  ),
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

CREATE INDEX asset_part_site_sync_idx ON asset_part (site_id, sync_seq);
CREATE INDEX asset_part_asset_idx ON asset_part (asset_id) WHERE deleted_at IS NULL;
CREATE INDEX asset_part_part_idx ON asset_part (part_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX asset_part_unique_active_idx ON asset_part (asset_id, part_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_asset_part_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  a asset%ROWTYPE;
  p part%ROWTYPE;
  site_org uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
                           OR NEW.part_id IS DISTINCT FROM OLD.part_id) THEN
    RAISE EXCEPTION 'asset_part_scope_fixed';
  END IF;

  SELECT * INTO a FROM asset WHERE id = NEW.asset_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND a.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'asset_missing';
  END IF;
  IF a.site_id IS DISTINCT FROM NEW.site_id THEN
    RAISE EXCEPTION 'asset_other_site';
  END IF;
  IF a.state = 'retired' AND NEW.deleted_at IS NULL THEN
    RAISE EXCEPTION 'asset_retired';
  END IF;

  SELECT s.organisation_id INTO site_org FROM site s WHERE s.id = NEW.site_id AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site_missing';
  END IF;

  SELECT * INTO p FROM part WHERE id = NEW.part_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND p.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'part_missing';
  END IF;
  IF p.organisation_id IS DISTINCT FROM site_org THEN
    RAISE EXCEPTION 'part_other_organisation';
  END IF;
  IF p.site_id IS NOT NULL AND p.site_id IS DISTINCT FROM NEW.site_id THEN
    RAISE EXCEPTION 'part_other_site';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_asset_part_rules BEFORE INSERT OR UPDATE ON asset_part
  FOR EACH ROW EXECUTE FUNCTION hum_asset_part_rules();
SELECT hum_attach_record_table('asset_part');

CREATE TABLE asset_type_part (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  asset_type_id uuid NOT NULL REFERENCES asset_type (id),
  part_id uuid NOT NULL REFERENCES part (id),
  notes text CHECK (
    notes IS NULL
    OR (notes = btrim(notes) AND length(notes) BETWEEN 1 AND 500)
  ),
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

CREATE INDEX asset_type_part_org_sync_idx ON asset_type_part (organisation_id, sync_seq);
CREATE INDEX asset_type_part_type_idx ON asset_type_part (asset_type_id) WHERE deleted_at IS NULL;
CREATE INDEX asset_type_part_part_idx ON asset_type_part (part_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX asset_type_part_unique_active_idx ON asset_type_part (asset_type_id, part_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_asset_type_part_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  t asset_type%ROWTYPE;
  p part%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
                           OR NEW.asset_type_id IS DISTINCT FROM OLD.asset_type_id
                           OR NEW.part_id IS DISTINCT FROM OLD.part_id) THEN
    RAISE EXCEPTION 'asset_type_part_scope_fixed';
  END IF;

  SELECT * INTO t FROM asset_type WHERE id = NEW.asset_type_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND t.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'asset_type_missing';
  END IF;
  IF t.organisation_id IS DISTINCT FROM NEW.organisation_id THEN
    RAISE EXCEPTION 'asset_type_other_organisation';
  END IF;

  SELECT * INTO p FROM part WHERE id = NEW.part_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND p.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'part_missing';
  END IF;
  IF p.organisation_id IS DISTINCT FROM NEW.organisation_id THEN
    RAISE EXCEPTION 'part_other_organisation';
  END IF;
  IF p.site_id IS NOT NULL THEN
    RAISE EXCEPTION 'part_not_shared';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_asset_type_part_rules BEFORE INSERT OR UPDATE ON asset_type_part
  FOR EACH ROW EXECUTE FUNCTION hum_asset_type_part_rules();
SELECT hum_attach_record_table('asset_type_part');

-- Technical documents on parts (Documents 2 & 10).
ALTER TABLE document ADD COLUMN part_id uuid REFERENCES part (id);
ALTER TABLE document
  DROP CONSTRAINT document_one_owner,
  ADD CONSTRAINT document_one_owner
    CHECK (num_nonnulls(asset_id, location_id, asset_type_id, work_order_id, pm_id, part_id) = 1),
  DROP CONSTRAINT document_scope,
  ADD CONSTRAINT document_scope
    CHECK (
      (asset_type_id IS NOT NULL AND site_id IS NULL)
      OR (part_id IS NOT NULL)
      OR (asset_type_id IS NULL AND part_id IS NULL AND site_id IS NOT NULL)
    );
CREATE INDEX document_part_idx ON document (part_id) WHERE part_id IS NOT NULL;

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
    ELSIF NEW.part_id IS NOT NULL THEN
      SELECT prt.site_id, prt.organisation_id INTO owner_site, owner_org
      FROM part prt
      LEFT JOIN site s ON s.id = prt.site_id
      WHERE prt.id = NEW.part_id AND prt.deleted_at IS NULL
        AND (prt.site_id IS NULL OR s.deleted_at IS NULL)
      FOR SHARE OF prt;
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
      NEW.asset_type_id, NEW.work_order_id, NEW.pm_id, NEW.part_id, NEW.kind, NEW.safety)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.asset_id, OLD.location_id,
      OLD.asset_type_id, OLD.work_order_id, OLD.pm_id, OLD.part_id, OLD.kind, OLD.safety)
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

CREATE OR REPLACE FUNCTION hum_document_owner(doc uuid, OUT kind text, OUT id uuid)
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d.asset_id IS NOT NULL THEN 'asset'
              WHEN d.location_id IS NOT NULL THEN 'location'
              WHEN d.work_order_id IS NOT NULL THEN 'work_order'
              WHEN d.pm_id IS NOT NULL THEN 'pm'
              WHEN d.part_id IS NOT NULL THEN 'part'
              ELSE 'asset_type' END,
         coalesce(d.asset_id, d.location_id, d.work_order_id, d.pm_id, d.part_id, d.asset_type_id)
  FROM document d WHERE d.id = doc
$$;
