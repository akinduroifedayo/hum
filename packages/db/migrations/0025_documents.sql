-- Technical documents on an asset, an asset type or a location (#172, Doc
-- rules 2-5, 8 and 9). A document is a titled record; its files are
-- numbered versions whose bytes arrive in parts over the same upload
-- contract as photos and recordings (0021). Nothing is deleted: archiving
-- takes a document out of everyday views, and every version stays.

-- Doc rule 9: an asset or location document takes its site's limit; an
-- asset type document serves every site, so it takes the smallest.
CREATE FUNCTION hum_document_max_bytes(site uuid, organisation uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    CASE WHEN site IS NOT NULL
      THEN (SELECT s.max_file_bytes FROM site s WHERE s.id = site)
      ELSE (SELECT min(s.max_file_bytes) FROM site s
            WHERE s.organisation_id = organisation AND s.deleted_at IS NULL)
    END,
    104857600)
$$;

CREATE TABLE document (
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  -- Null for an asset type's document, which belongs to the organisation.
  site_id uuid REFERENCES site (id),
  asset_id uuid REFERENCES asset (id),
  location_id uuid REFERENCES location (id),
  asset_type_id uuid REFERENCES asset_type (id),
  CONSTRAINT document_one_owner CHECK (num_nonnulls(asset_id, location_id, asset_type_id) = 1),
  CONSTRAINT document_scope CHECK ((site_id IS NULL) = (asset_type_id IS NOT NULL)),
  -- Work instructions join in #173.
  kind text NOT NULL DEFAULT 'technical' CHECK (kind IN ('technical')),
  -- Match the whitespace and line terminators removed by JavaScript trim().
  title text NOT NULL CHECK (
    title = btrim(title,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(title) BETWEEN 1 AND 200
  ),
  archived_at timestamptz,
  archived_by text,
  CONSTRAINT document_archived CHECK ((archived_at IS NULL) = (archived_by IS NULL)),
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
CREATE INDEX document_asset_idx ON document (asset_id) WHERE asset_id IS NOT NULL;
CREATE INDEX document_location_idx ON document (location_id) WHERE location_id IS NOT NULL;
CREATE INDEX document_asset_type_idx ON document (asset_type_id) WHERE asset_type_id IS NOT NULL;

CREATE TABLE document_version (
  -- Made by the client, so a repeated upload request finds the same row.
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  site_id uuid REFERENCES site (id),
  document_id uuid NOT NULL REFERENCES document (id),
  -- 1, 2, 3... per document, given when Hum verifies the file, so an
  -- abandoned upload leaves no gap.
  number integer CHECK (number > 0),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  mime_type text NOT NULL CHECK (mime_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
                                 AND length(mime_type) <= 255),
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  part_size integer NOT NULL CHECK (part_size BETWEEN 65536 AND 4194304),
  part_count integer NOT NULL,
  CONSTRAINT document_version_parts CHECK (part_count = ceil(byte_size::numeric / part_size)),
  -- Lower-case hex SHA-256 of the parts' raw SHA-256s, in order.
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  verified_at timestamptz,
  CONSTRAINT document_version_numbered CHECK ((number IS NULL) = (verified_at IS NULL)),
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
CREATE UNIQUE INDEX document_version_number ON document_version (document_id, number);

CREATE TABLE document_part (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  site_id uuid REFERENCES site (id),
  version_id uuid NOT NULL REFERENCES document_version (id),
  part_index integer NOT NULL CHECK (part_index >= 0),
  byte_size integer NOT NULL CHECK (byte_size > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  data bytea NOT NULL,
  CONSTRAINT document_part_bytes CHECK (
    length(data) = byte_size AND sha256(data) = decode(sha256, 'hex')),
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
CREATE UNIQUE INDEX document_part_once ON document_part (version_id, part_index);

-- Doc rule 4: a "Needs update" note against the version its author looked
-- at. A new verified version settles every open note; notes are kept.
CREATE TABLE document_note (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  site_id uuid REFERENCES site (id),
  document_id uuid NOT NULL REFERENCES document (id),
  version_id uuid NOT NULL REFERENCES document_version (id),
  note text NOT NULL CHECK (
    note = btrim(note,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(note) BETWEEN 1 AND 1000
  ),
  settled_at timestamptz,
  settled_by_version_id uuid REFERENCES document_version (id),
  CONSTRAINT document_note_settled CHECK ((settled_at IS NULL) = (settled_by_version_id IS NULL)),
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
CREATE INDEX document_note_open_idx ON document_note (document_id) WHERE settled_at IS NULL;

-- Every writer goes through these rules. A document belongs to one live
-- owner in its own scope, and that owner never changes. Archiving stamps
-- who and when, and an archived document changes no further. Nothing is
-- ever removed.
CREATE FUNCTION hum_document_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  owner_site uuid;
  owner_org uuid;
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
    ELSE
      SELECT NULL::uuid, t.organisation_id INTO owner_site, owner_org
      FROM asset_type t WHERE t.id = NEW.asset_type_id AND t.deleted_at IS NULL FOR SHARE;
    END IF;
    IF owner_org IS NULL OR owner_org <> NEW.organisation_id
       OR owner_site IS DISTINCT FROM NEW.site_id THEN
      RAISE EXCEPTION 'document_owner_missing';
    END IF;
    NEW.archived_at := NULL;
    NEW.archived_by := NULL;
    NEW.deleted_at := NULL;
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'document_kept';
  END IF;
  IF OLD.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'document_archived';
  END IF;
  IF (NEW.organisation_id, NEW.site_id, NEW.asset_id, NEW.location_id,
      NEW.asset_type_id, NEW.kind)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.asset_id, OLD.location_id,
      OLD.asset_type_id, OLD.kind) THEN
    RAISE EXCEPTION 'document_fixed';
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

CREATE TRIGGER hum_a_document_rules BEFORE INSERT OR UPDATE ON document
  FOR EACH ROW EXECUTE FUNCTION hum_document_rules();

SELECT hum_attach_record_table('document');

-- A version takes its document's scope and joins only a live, unarchived
-- document, within the largest file its owner accepts. Its own fields never
-- change. Only its author stamps it verified, once every part is in and the
-- digest matches; that stamp gives it the next number under the document's
-- row lock, so two uploads finishing together never share one.
CREATE FUNCTION hum_document_version_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  doc document%ROWTYPE;
  parts record;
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
    RETURN NEW;
  END IF;

  IF (NEW.organisation_id, NEW.site_id, NEW.document_id, NEW.file_name, NEW.mime_type,
      NEW.byte_size, NEW.part_size, NEW.part_count, NEW.digest, NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.document_id, OLD.file_name, OLD.mime_type,
      OLD.byte_size, OLD.part_size, OLD.part_count, OLD.digest, OLD.deleted_at)
     OR (OLD.verified_at IS NOT NULL
         AND (NEW.verified_at, NEW.number) IS DISTINCT FROM (OLD.verified_at, OLD.number))
     OR (OLD.verified_at IS NULL AND NEW.verified_at IS NULL AND NEW.number IS NOT NULL) THEN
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
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_document_version_rules BEFORE INSERT OR UPDATE ON document_version
  FOR EACH ROW EXECUTE FUNCTION hum_document_version_rules();

SELECT hum_attach_record_table('document_version');

-- A new verified version settles every open note on its document, as the
-- version's author, in the transaction that verified it.
CREATE FUNCTION hum_document_version_settles() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE document_note SET settled_at = NEW.verified_at, settled_by_version_id = NEW.id
  WHERE document_id = NEW.document_id AND settled_at IS NULL;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_z_document_version_settles AFTER UPDATE OF verified_at ON document_version
  FOR EACH ROW WHEN (OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL)
  EXECUTE FUNCTION hum_document_version_settles();

-- A part comes only from the version's author, while it is unverified and
-- its document unarchived, at the version's index and length. It never
-- changes.
CREATE FUNCTION hum_document_part_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  file document_version%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'document_part_fixed';
  END IF;
  SELECT * INTO file FROM document_version WHERE id = NEW.version_id;
  IF NOT FOUND OR file.created_by <> hum_current_actor() THEN
    RAISE EXCEPTION 'document_version_unknown';
  END IF;
  IF file.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'document_version_fixed';
  END IF;
  IF EXISTS (SELECT 1 FROM document d WHERE d.id = file.document_id AND d.archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'document_archived';
  END IF;
  IF NEW.part_index >= file.part_count THEN
    RAISE EXCEPTION 'part_out_of_range';
  END IF;
  IF NEW.byte_size <> least(file.part_size, file.byte_size - NEW.part_index::bigint * file.part_size) THEN
    RAISE EXCEPTION 'part_size_wrong';
  END IF;
  NEW.organisation_id := file.organisation_id;
  NEW.site_id := file.site_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_document_part_rules BEFORE INSERT OR UPDATE ON document_part
  FOR EACH ROW EXECUTE FUNCTION hum_document_part_rules();

SELECT hum_attach_record_table('document_part');

-- A note goes on a verified version of a live, unarchived document and
-- takes its scope. Only its settling ever changes, once, to a newer
-- verified version of the same document.
CREATE FUNCTION hum_document_note_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  doc document%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO doc FROM document WHERE id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'document_unknown';
    END IF;
    IF doc.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'document_archived';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM document_version v WHERE v.id = NEW.version_id
                   AND v.document_id = NEW.document_id AND v.verified_at IS NOT NULL) THEN
      RAISE EXCEPTION 'document_version_unknown';
    END IF;
    NEW.organisation_id := doc.organisation_id;
    NEW.site_id := doc.site_id;
    NEW.settled_at := NULL;
    NEW.settled_by_version_id := NULL;
    NEW.deleted_at := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.organisation_id, NEW.site_id, NEW.document_id, NEW.version_id, NEW.note,
      NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.organisation_id, OLD.site_id, OLD.document_id, OLD.version_id, OLD.note,
      OLD.deleted_at)
     OR (OLD.settled_at IS NOT NULL
         AND (NEW.settled_at, NEW.settled_by_version_id)
             IS DISTINCT FROM (OLD.settled_at, OLD.settled_by_version_id))
     OR (OLD.settled_at IS NULL AND NEW.settled_at IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM document_version v
           WHERE v.id = NEW.settled_by_version_id AND v.document_id = OLD.document_id
             AND v.verified_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'document_note_fixed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_document_note_rules BEFORE INSERT OR UPDATE ON document_note
  FOR EACH ROW EXECUTE FUNCTION hum_document_note_rules();

SELECT hum_attach_record_table('document_note');

-- The audit trigger finds an entry's organisation through its site; an
-- organisation-wide row whose site_id is null (an asset type's document)
-- carries the organisation itself.
CREATE FUNCTION hum_audit_organisation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.organisation_id IS NULL AND NEW.site_id IS NULL THEN
    NEW.organisation_id := (NEW.after_value ->> 'organisation_id')::uuid;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_audit_organisation BEFORE INSERT ON audit_entry
  FOR EACH ROW EXECUTE FUNCTION hum_audit_organisation();

ALTER TABLE audit_export ADD COLUMN with_company_document_notes boolean NOT NULL DEFAULT false;

-- The record a document entry belongs to in the audit trail: the asset,
-- location or asset type that owns the document.
CREATE FUNCTION hum_document_owner(doc uuid, OUT kind text, OUT id uuid)
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d.asset_id IS NOT NULL THEN 'asset'
              WHEN d.location_id IS NOT NULL THEN 'location'
              ELSE 'asset_type' END,
         coalesce(d.asset_id, d.location_id, d.asset_type_id)
  FROM document d WHERE d.id = doc
$$;

-- Part bytes never reach the audit trail.
CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    WHEN 'site_ai_setting' THEN ARRAY['secret', 'secret_last4']
    WHEN 'equipment_flag_photo' THEN ARRAY['data']
    WHEN 'media_part' THEN ARRAY['data']
    WHEN 'document_part' THEN ARRAY['data']
    ELSE ARRAY[]::text[]
  END
$$;
