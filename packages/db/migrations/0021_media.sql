-- Photos and recordings on a work order (#160, WO rule 20, AI rule 9, Doc
-- rule 9). A file's details are a small synced `media` record; its bytes
-- arrive in parts over their own resumable route and are never synced.
-- Hum alone says a file is verified: every part's hash checked, and the
-- file's digest recomputed from them.

-- Doc rule 9: the largest file a site accepts. AI rule 9: how long it keeps
-- recordings (a number of days, for good, or until the draft is confirmed).
ALTER TABLE site
  ADD COLUMN max_file_bytes bigint NOT NULL DEFAULT 104857600
    CHECK (max_file_bytes > 0),
  ADD COLUMN recording_keep text NOT NULL DEFAULT 'days'
    CHECK (recording_keep IN ('days', 'forever', 'until_confirmed')),
  ADD COLUMN recording_keep_days integer DEFAULT 90
    CHECK (recording_keep_days BETWEEN 1 AND 3650),
  ADD CONSTRAINT site_recording_keep_days
    CHECK (recording_keep <> 'days' OR recording_keep_days IS NOT NULL);

CREATE TABLE media (
  -- Made by the phone, so it is the same before and after upload.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  kind text NOT NULL CHECK (kind IN ('photo', 'recording')),
  mime_type text NOT NULL,
  CONSTRAINT media_type CHECK (
    (kind = 'photo' AND mime_type = 'image/jpeg')
    OR (kind = 'recording' AND mime_type = 'audio/mp4')),
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  part_size integer NOT NULL CHECK (part_size BETWEEN 65536 AND 4194304),
  part_count integer NOT NULL,
  CONSTRAINT media_parts CHECK (part_count = ceil(byte_size::numeric / part_size)),
  duration_ms integer CHECK (duration_ms > 0),
  CONSTRAINT media_duration CHECK ((kind = 'recording') = (duration_ms IS NOT NULL)),
  -- Lower-case hex SHA-256 of the parts' raw SHA-256s, in order.
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  verified_at timestamptz,
  purged_at timestamptz,
  purge_reason text CHECK (purge_reason IN ('retention', 'deleted')),
  CONSTRAINT media_purged CHECK ((purged_at IS NULL) = (purge_reason IS NULL)),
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
CREATE INDEX media_site_sync_idx ON media (site_id, sync_seq);
CREATE INDEX media_work_order_idx ON media (work_order_id);

CREATE TABLE media_part (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  media_id uuid NOT NULL REFERENCES media (id),
  part_index integer NOT NULL CHECK (part_index >= 0),
  byte_size integer NOT NULL CHECK (byte_size > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- Null once the file is purged or deleted.
  data bytea,
  CONSTRAINT media_part_bytes CHECK (
    data IS NULL OR (length(data) = byte_size AND sha256(data) = decode(sha256, 'hex'))),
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
CREATE UNIQUE INDEX media_part_once ON media_part (media_id, part_index);

-- Every writer goes through these rules. A file is attached to a live work
-- order at its site that is not Closed or Cancelled, within the site's
-- largest file. Its own fields never change. Only its author stamps it
-- verified, and only once every part is in and the digest matches. Purged
-- and deleted are for good.
CREATE FUNCTION hum_media_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  orders work_order%ROWTYPE;
  largest bigint;
  parts record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO orders FROM work_order WHERE id = NEW.work_order_id FOR SHARE;
    IF NOT FOUND OR orders.deleted_at IS NOT NULL OR orders.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'media_work_order_missing';
    END IF;
    IF orders.status IN ('closed', 'cancelled') THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    SELECT max_file_bytes INTO largest FROM site WHERE id = NEW.site_id;
    IF NEW.byte_size > largest THEN
      RAISE EXCEPTION 'file_too_large';
    END IF;
    NEW.verified_at := NULL;
    NEW.purged_at := NULL;
    NEW.purge_reason := NULL;
    NEW.deleted_at := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.site_id, NEW.work_order_id, NEW.kind, NEW.mime_type, NEW.byte_size,
      NEW.part_size, NEW.part_count, NEW.duration_ms, NEW.digest)
     IS DISTINCT FROM
     (OLD.site_id, OLD.work_order_id, OLD.kind, OLD.mime_type, OLD.byte_size,
      OLD.part_size, OLD.part_count, OLD.duration_ms, OLD.digest)
     OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at)
     OR (OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at)
     OR (OLD.purged_at IS NOT NULL
         AND (NEW.purged_at, NEW.purge_reason) IS DISTINCT FROM (OLD.purged_at, OLD.purge_reason))
     OR (NEW.deleted_at IS NOT NULL AND NEW.purged_at IS NULL) THEN
    RAISE EXCEPTION 'media_fixed';
  END IF;

  IF OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL THEN
    IF actor <> OLD.created_by OR NEW.purged_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_fixed';
    END IF;
    SELECT count(*) AS n, coalesce(sum(p.byte_size), 0) AS bytes,
           encode(sha256(coalesce(string_agg(decode(p.sha256, 'hex'), ''::bytea
                                             ORDER BY p.part_index), ''::bytea)), 'hex') AS digest
      INTO parts FROM media_part p WHERE p.media_id = OLD.id AND p.data IS NOT NULL;
    IF parts.n <> OLD.part_count OR parts.bytes <> OLD.byte_size THEN
      RAISE EXCEPTION 'media_parts_missing';
    END IF;
    IF parts.digest <> OLD.digest THEN
      RAISE EXCEPTION 'media_digest_mismatch';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_media_rules BEFORE INSERT OR UPDATE ON media
  FOR EACH ROW EXECUTE FUNCTION hum_media_rules();

SELECT hum_attach_record_table('media');

-- A part comes only from the file's author, while the file is live and not
-- yet verified, at the file's index and length. It never changes, except
-- its bytes cleared when the file is purged or deleted.
CREATE FUNCTION hum_media_part_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  file media%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO file FROM media WHERE id = NEW.media_id;
    IF NOT FOUND OR file.site_id <> NEW.site_id OR file.created_by <> hum_current_actor() THEN
      RAISE EXCEPTION 'media_unknown';
    END IF;
    IF file.deleted_at IS NOT NULL OR file.purged_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_gone';
    END IF;
    IF file.verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_fixed';
    END IF;
    IF NEW.part_index >= file.part_count THEN
      RAISE EXCEPTION 'part_out_of_range';
    END IF;
    IF NEW.byte_size <> least(file.part_size, file.byte_size - NEW.part_index::bigint * file.part_size) THEN
      RAISE EXCEPTION 'part_size_wrong';
    END IF;
    IF NEW.data IS NULL THEN
      RAISE EXCEPTION 'part_size_wrong';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.site_id, NEW.media_id, NEW.part_index, NEW.byte_size, NEW.sha256, NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.site_id, OLD.media_id, OLD.part_index, OLD.byte_size, OLD.sha256, OLD.deleted_at)
     OR NEW.data IS NOT NULL THEN
    RAISE EXCEPTION 'media_part_fixed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_media_part_rules BEFORE INSERT OR UPDATE ON media_part
  FOR EACH ROW EXECUTE FUNCTION hum_media_part_rules();

SELECT hum_attach_record_table('media_part');

-- WO rule 20: a work order is not Closed while a photo or recording on it
-- is still on its way. The live file row is checked after the work order's
-- row lock, which a new file's insert shares, so the two never cross.
CREATE FUNCTION hum_work_order_media_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status <> 'closed' AND EXISTS (
    SELECT 1 FROM media m
    WHERE m.work_order_id = NEW.id AND m.deleted_at IS NULL
      AND m.purged_at IS NULL AND m.verified_at IS NULL) THEN
    RAISE EXCEPTION 'work_order_media_uploading';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_work_order_media_gate BEFORE UPDATE OF status ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_media_gate();

-- When a recording's bytes are due to go (AI rule 9), or null for never:
-- after the site's days, never when kept for good, and when its draft was
-- confirmed for `until_confirmed`. Drafts arrive with #165, which passes
-- their confirmed time; until then the sweep passes null.
CREATE FUNCTION hum_recording_purge_at(keep text, days integer, made timestamptz,
                                       confirmed timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE keep
    WHEN 'days' THEN made + make_interval(days => days)
    WHEN 'until_confirmed' THEN confirmed
  END
$$;

-- Part bytes never reach the audit trail, and clearing them writes no entry
-- per part: the file's own purge or delete entry says it.
CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    WHEN 'site_ai_setting' THEN ARRAY['secret', 'secret_last4']
    WHEN 'equipment_flag_photo' THEN ARRAY['data']
    WHEN 'media_part' THEN ARRAY['data']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE OR REPLACE FUNCTION hum_quiet_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'auth_session' THEN ARRAY['last_seen_at']
    WHEN 'sync_conflict' THEN ARRAY['undo_until', 'undo_held_until']
    WHEN 'media_part' THEN ARRAY['data']
    ELSE ARRAY[]::text[]
  END
$$;
