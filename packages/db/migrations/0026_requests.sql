-- Requests by QR (#167, WO rule 3, Roles rule 7). Anyone who scans an
-- asset's or location's label can report a problem with photos, with no
-- account, and follow it from a link. A request is its own record, never a
-- work order; a planner decides it later (#168).

-- Roles rule 7: what a site asks of a request, all changed by an Admin
-- through the sites API.
ALTER TABLE site
  ADD COLUMN request_sign_in_required boolean NOT NULL DEFAULT false,
  ADD COLUMN request_limit_per_code integer NOT NULL DEFAULT 10
    CHECK (request_limit_per_code BETWEEN 1 AND 1000),
  ADD COLUMN request_limit_per_device integer NOT NULL DEFAULT 5
    CHECK (request_limit_per_device BETWEEN 1 AND 1000),
  ADD COLUMN request_photo_limit integer NOT NULL DEFAULT 5
    CHECK (request_photo_limit BETWEEN 1 AND 20);

-- An Admin pauses one label for requests; the label still opens the record
-- for the site's people.
ALTER TABLE asset ADD COLUMN requests_paused boolean NOT NULL DEFAULT false;
ALTER TABLE location ADD COLUMN requests_paused boolean NOT NULL DEFAULT false;

CREATE TABLE request (
  -- Made by the sender, so sending again finds the same request.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  -- The label it came from: the asset's, or the location's when no asset.
  asset_id uuid REFERENCES asset (id),
  -- For an asset, where the asset was when the request was sent.
  location_id uuid NOT NULL REFERENCES location (id),
  description text NOT NULL CHECK (
    description = btrim(description,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(description) BETWEEN 1 AND 2000
  ),
  -- What the requester sees. Only `sent` is set in #167; #168 decides.
  state text NOT NULL DEFAULT 'sent'
    CHECK (state IN ('sent', 'approved', 'merged', 'rejected')),
  work_order_id uuid REFERENCES work_order (id),
  reject_reason text CHECK (
    reject_reason = btrim(reject_reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reject_reason) BETWEEN 1 AND 2000
  ),
  decided_at timestamptz,
  CONSTRAINT request_decision CHECK (CASE state
    WHEN 'sent' THEN work_order_id IS NULL AND reject_reason IS NULL AND decided_at IS NULL
    WHEN 'rejected' THEN work_order_id IS NULL AND reject_reason IS NOT NULL AND decided_at IS NOT NULL
    ELSE work_order_id IS NOT NULL AND reject_reason IS NULL AND decided_at IS NOT NULL
  END),
  -- The SHA-256 of the link's token; the token itself is never stored.
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  -- Salted hashes of the sender's device cookie and address, for the hourly
  -- limits. Never the raw values; never sent to a device or the audit trail.
  device_hash text NOT NULL CHECK (device_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text NOT NULL CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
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
CREATE UNIQUE INDEX request_token_idx ON request (token_hash);
CREATE INDEX request_site_sync_idx ON request (site_id, sync_seq);
CREATE INDEX request_asset_label_idx ON request (asset_id, created_at)
  WHERE asset_id IS NOT NULL;
CREATE INDEX request_location_label_idx ON request (location_id, created_at)
  WHERE asset_id IS NULL;
CREATE INDEX request_device_idx ON request (site_id, device_hash, created_at);
CREATE INDEX request_ip_idx ON request (site_id, ip_hash, created_at);

-- Every writer goes through these rules. A request starts Sent, on a live
-- label at its site that isn't paused. Someone with no account sends it as
-- `request:<its id>`, never at a site that requires sign-in. Its own fields
-- never change, it is never removed, and it is decided once.
CREATE FUNCTION hum_request_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  thing asset%ROWTYPE;
  place location%ROWTYPE;
  orders work_order%ROWTYPE;
  signed_in_only boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'sent' THEN
      RAISE EXCEPTION 'request_start_state';
    END IF;
    IF actor LIKE 'request:%' THEN
      IF actor <> 'request:' || NEW.id THEN
        RAISE EXCEPTION 'request_actor';
      END IF;
      SELECT request_sign_in_required INTO signed_in_only FROM site WHERE id = NEW.site_id;
      IF signed_in_only THEN
        RAISE EXCEPTION 'request_sign_in_required';
      END IF;
    END IF;
    IF NEW.asset_id IS NOT NULL THEN
      SELECT * INTO thing FROM asset WHERE id = NEW.asset_id FOR SHARE;
      IF NOT FOUND OR thing.deleted_at IS NOT NULL OR thing.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'request_place_missing';
      END IF;
      IF thing.requests_paused THEN
        RAISE EXCEPTION 'request_paused';
      END IF;
      NEW.location_id := thing.location_id;
    END IF;
    SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
    IF NOT FOUND OR place.deleted_at IS NOT NULL OR place.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'request_place_missing';
    END IF;
    IF NEW.asset_id IS NULL AND place.requests_paused THEN
      RAISE EXCEPTION 'request_paused';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.site_id, NEW.asset_id, NEW.location_id, NEW.description, NEW.token_hash,
      NEW.device_hash, NEW.ip_hash, NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.site_id, OLD.asset_id, OLD.location_id, OLD.description, OLD.token_hash,
      OLD.device_hash, OLD.ip_hash, OLD.deleted_at) THEN
    RAISE EXCEPTION 'request_fixed';
  END IF;
  IF (NEW.state, NEW.work_order_id, NEW.reject_reason)
     IS DISTINCT FROM (OLD.state, OLD.work_order_id, OLD.reject_reason) THEN
    IF OLD.state <> 'sent' THEN
      RAISE EXCEPTION 'request_decided';
    END IF;
    IF NEW.work_order_id IS NOT NULL THEN
      SELECT * INTO orders FROM work_order WHERE id = NEW.work_order_id FOR SHARE;
      IF NOT FOUND OR orders.deleted_at IS NOT NULL OR orders.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'request_work_order_missing';
      END IF;
    END IF;
    NEW.decided_at := clock_timestamp();
  ELSIF NEW.decided_at IS DISTINCT FROM OLD.decided_at THEN
    RAISE EXCEPTION 'request_fixed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_request_rules BEFORE INSERT OR UPDATE ON request
  FOR EACH ROW EXECUTE FUNCTION hum_request_rules();

SELECT hum_attach_record_table('request');

-- A request's photos ride the #160 media pipeline. A file belongs to exactly
-- one work order or one request; on a request it is a photo.
ALTER TABLE media
  ALTER COLUMN work_order_id DROP NOT NULL,
  ADD COLUMN request_id uuid REFERENCES request (id),
  ADD CONSTRAINT media_one_owner CHECK (num_nonnulls(work_order_id, request_id) = 1),
  ADD CONSTRAINT media_request_photo CHECK (request_id IS NULL OR kind = 'photo');
CREATE INDEX media_request_idx ON media (request_id) WHERE request_id IS NOT NULL;

-- As 0022_media_missing, plus requests: a request's photo comes from the request's own
-- sender while it is Sent, within the site's photo limit (Roles rule 7).
CREATE OR REPLACE FUNCTION hum_media_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  orders work_order%ROWTYPE;
  asked request%ROWTYPE;
  largest bigint;
  most integer;
  parts record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.request_id IS NOT NULL THEN
      SELECT * INTO asked FROM request WHERE id = NEW.request_id FOR UPDATE;
      IF NOT FOUND OR asked.deleted_at IS NOT NULL OR asked.site_id <> NEW.site_id
         OR asked.created_by <> actor THEN
        RAISE EXCEPTION 'media_request_missing';
      END IF;
      IF asked.state <> 'sent' THEN
        RAISE EXCEPTION 'request_decided';
      END IF;
      SELECT request_photo_limit INTO most FROM site WHERE id = NEW.site_id;
      IF (SELECT count(*) FROM media WHERE request_id = NEW.request_id) >= most THEN
        RAISE EXCEPTION 'request_too_many_photos';
      END IF;
    ELSE
      SELECT * INTO orders FROM work_order WHERE id = NEW.work_order_id FOR SHARE;
      IF NOT FOUND OR orders.deleted_at IS NOT NULL OR orders.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'media_work_order_missing';
      END IF;
      IF orders.status = 'cancelled' THEN
        RAISE EXCEPTION 'work_order_locked';
      END IF;
    END IF;
    SELECT max_file_bytes INTO largest FROM site WHERE id = NEW.site_id;
    IF NEW.byte_size > largest THEN
      RAISE EXCEPTION 'file_too_large';
    END IF;
    NEW.verified_at := NULL;
    NEW.purged_at := NULL;
    NEW.purge_reason := NULL;
    NEW.deleted_at := NULL;
    NEW.missing_at := NULL;
    NEW.missing_by := NULL;
    NEW.missing_by_name := NULL;
    NEW.missing_by_role := NULL;
    NEW.missing_reason := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.site_id, NEW.work_order_id, NEW.request_id, NEW.kind, NEW.mime_type,
      NEW.byte_size, NEW.part_size, NEW.part_count, NEW.duration_ms, NEW.digest)
     IS DISTINCT FROM
     (OLD.site_id, OLD.work_order_id, OLD.request_id, OLD.kind, OLD.mime_type,
      OLD.byte_size, OLD.part_size, OLD.part_count, OLD.duration_ms, OLD.digest)
     OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at)
     OR (OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at)
     OR (OLD.purged_at IS NOT NULL
         AND (NEW.purged_at, NEW.purge_reason) IS DISTINCT FROM (OLD.purged_at, OLD.purge_reason))
     OR (NEW.deleted_at IS NOT NULL AND NEW.purged_at IS NULL) THEN
    RAISE EXCEPTION 'media_fixed';
  END IF;

  IF OLD.missing_at IS NULL AND NEW.missing_at IS NOT NULL THEN
    IF OLD.request_id IS NOT NULL THEN
      RAISE EXCEPTION 'media_work_order_missing';
    END IF;
    IF OLD.deleted_at IS NOT NULL OR OLD.purged_at IS NOT NULL
       OR NEW.deleted_at IS NOT NULL OR NEW.purged_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_gone';
    END IF;
    IF OLD.verified_at IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_verified';
    END IF;
    SELECT * INTO orders FROM work_order WHERE id = OLD.work_order_id FOR SHARE;
    IF orders.status IN ('closed', 'cancelled') THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    NEW.missing_at := now();
    NEW.missing_by := actor;
    NEW.missing_by_name := hum_actor_name(actor);
    NEW.missing_by_role := nullif(current_setting('hum.actor_role', true), '');
  ELSIF OLD.missing_at IS NOT NULL AND NEW.missing_at IS NULL THEN
    IF OLD.verified_at IS NOT NULL OR NEW.verified_at IS NULL THEN
      RAISE EXCEPTION 'media_fixed';
    END IF;
  ELSIF (NEW.missing_at, NEW.missing_by, NEW.missing_by_name, NEW.missing_by_role,
         NEW.missing_reason)
        IS DISTINCT FROM
        (OLD.missing_at, OLD.missing_by, OLD.missing_by_name, OLD.missing_by_role,
         OLD.missing_reason) THEN
    RAISE EXCEPTION 'media_already_missing';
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

-- The link's token hash and the sender's hashes never reach the audit trail.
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
    WHEN 'request' THEN ARRAY['token_hash', 'device_hash', 'ip_hash']
    ELSE ARRAY[]::text[]
  END
$$;
