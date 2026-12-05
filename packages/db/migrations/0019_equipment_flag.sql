-- Equipment flags (#98, Foundation rule 9). Someone who cannot add assets
-- flags equipment that has no record: a name in their own words and the
-- location it is in, plus an optional photo, note and the asset it was found
-- on or near. Someone who may add assets adds it (or attaches the flag to an
-- asset already added), or dismisses it with a reason. A flag is never an
-- asset and is never removed. The first action to reach Hum stands.

-- One photo a person took for a flag. A row of its own so the flag's audit
-- entries name the photo, never carry its bytes, and a list can leave it
-- out. It never changes after it is made.
CREATE TABLE equipment_flag_photo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- One JPEG in base64, at most about 1 MB.
  data text NOT NULL CHECK (
    length(data) BETWEEN 8 AND 1400000 AND data ~ '^/9j/[A-Za-z0-9+/]*={0,2}$'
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
CREATE INDEX equipment_flag_photo_site_sync_idx ON equipment_flag_photo (site_id, sync_seq);

CREATE FUNCTION hum_equipment_flag_photo_fixed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'flag_photo_invalid';
END;
$$;

CREATE TRIGGER hum_a_equipment_flag_photo_fixed BEFORE UPDATE ON equipment_flag_photo
  FOR EACH ROW EXECUTE FUNCTION hum_equipment_flag_photo_fixed();

SELECT hum_attach_record_table('equipment_flag_photo');

CREATE TABLE equipment_flag (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 200
  ),
  location_id uuid NOT NULL REFERENCES location (id),
  near_asset_id uuid REFERENCES asset (id),
  note text CHECK (
    note = btrim(note,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(note) BETWEEN 1 AND 2000
  ),
  photo_id uuid REFERENCES equipment_flag_photo (id),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'added', 'dismissed')),
  asset_id uuid REFERENCES asset (id),
  added_new boolean NOT NULL DEFAULT false,
  photo_on_asset boolean NOT NULL DEFAULT false,
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  withdrawn boolean NOT NULL DEFAULT false,
  -- Stamped by the rules trigger from the actor, never from what a writer sends.
  raised_by_name text NOT NULL DEFAULT '',
  handled_by text,
  handled_by_name text,
  handled_role text,
  handled_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  -- Waiting, Added (with its asset) or Dismissed (with a reason, or withdrawn
  -- by its raiser); nothing in between.
  CONSTRAINT equipment_flag_status_fields CHECK (
    (status = 'waiting' AND asset_id IS NULL AND reason IS NULL AND NOT withdrawn
     AND NOT added_new AND NOT photo_on_asset AND handled_by IS NULL AND handled_at IS NULL)
    OR (status = 'added' AND asset_id IS NOT NULL AND reason IS NULL AND NOT withdrawn
        AND (NOT photo_on_asset OR (added_new AND photo_id IS NOT NULL))
        AND handled_by IS NOT NULL AND handled_at IS NOT NULL)
    OR (status = 'dismissed' AND asset_id IS NULL AND NOT added_new AND NOT photo_on_asset
        AND withdrawn = (reason IS NULL)
        AND handled_by IS NOT NULL AND handled_at IS NOT NULL)
  )
);
CREATE INDEX equipment_flag_site_sync_idx ON equipment_flag (site_id, sync_seq);
CREATE INDEX equipment_flag_asset_idx ON equipment_flag (asset_id);

CREATE FUNCTION hum_actor_name(actor text) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT p.name FROM person p
     WHERE actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND p.id = actor::uuid),
    actor)
$$;

-- Every writer (flags API, sync) goes through these rules. Own fields change
-- only while the flag waits and only by its raiser. Status changes only from
-- Waiting, except attaching a flag a handler dismissed first (rule 9, two
-- handlers); a withdrawn flag is never handled. Who handled it and when are
-- stamped here from the actor and the role it acted in.
CREATE FUNCTION hum_equipment_flag_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  place location%ROWTYPE;
  thing asset%ROWTYPE;
  photo equipment_flag_photo%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.status := 'waiting';
    NEW.asset_id := NULL;
    NEW.added_new := false;
    NEW.photo_on_asset := false;
    NEW.reason := NULL;
    NEW.withdrawn := false;
    NEW.handled_by := NULL;
    NEW.handled_by_name := NULL;
    NEW.handled_role := NULL;
    NEW.handled_at := NULL;
    NEW.raised_by_name := hum_actor_name(actor);
  ELSE
    IF NEW.site_id IS DISTINCT FROM OLD.site_id
       OR NEW.raised_by_name IS DISTINCT FROM OLD.raised_by_name
       OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'flag_kept';
    END IF;

    IF (NEW.name, NEW.location_id, NEW.near_asset_id, NEW.note, NEW.photo_id)
       IS DISTINCT FROM
       (OLD.name, OLD.location_id, OLD.near_asset_id, OLD.note, OLD.photo_id) THEN
      IF OLD.status <> 'waiting' OR NEW.status <> 'waiting' THEN
        RAISE EXCEPTION 'flag_handled';
      END IF;
      IF actor <> OLD.created_by THEN
        RAISE EXCEPTION 'flag_not_raiser';
      END IF;
    END IF;

    IF (NEW.status, NEW.asset_id, NEW.added_new, NEW.photo_on_asset, NEW.reason, NEW.withdrawn)
       IS DISTINCT FROM
       (OLD.status, OLD.asset_id, OLD.added_new, OLD.photo_on_asset, OLD.reason, OLD.withdrawn) THEN
      IF OLD.status = 'dismissed' AND OLD.withdrawn THEN
        RAISE EXCEPTION 'flag_withdrawn';
      END IF;
      IF NOT (OLD.status = 'waiting' AND NEW.status <> 'waiting')
         AND NOT (OLD.status = 'dismissed' AND NEW.status = 'added' AND NOT NEW.added_new) THEN
        RAISE EXCEPTION 'flag_handled';
      END IF;
      IF NEW.withdrawn AND actor <> OLD.created_by THEN
        RAISE EXCEPTION 'flag_not_raiser';
      END IF;
      NEW.handled_by := actor;
      NEW.handled_by_name := hum_actor_name(actor);
      NEW.handled_role := nullif(current_setting('hum.actor_role', true), '');
      NEW.handled_at := clock_timestamp();
    ELSE
      NEW.handled_by := OLD.handled_by;
      NEW.handled_by_name := OLD.handled_by_name;
      NEW.handled_role := OLD.handled_role;
      NEW.handled_at := OLD.handled_at;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' OR NEW.location_id IS DISTINCT FROM OLD.location_id THEN
    SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
    IF NOT FOUND OR place.deleted_at IS NOT NULL OR place.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'flag_location_missing';
    END IF;
  END IF;

  IF NEW.near_asset_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.near_asset_id IS DISTINCT FROM OLD.near_asset_id) THEN
    SELECT * INTO thing FROM asset WHERE id = NEW.near_asset_id;
    IF NOT FOUND OR thing.deleted_at IS NOT NULL OR thing.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'flag_asset_missing';
    END IF;
  END IF;

  IF NEW.photo_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.photo_id IS DISTINCT FROM OLD.photo_id) THEN
    SELECT * INTO photo FROM equipment_flag_photo WHERE id = NEW.photo_id;
    IF NOT FOUND OR photo.site_id <> NEW.site_id OR photo.created_by <> actor THEN
      RAISE EXCEPTION 'flag_photo_invalid';
    END IF;
  END IF;

  IF NEW.asset_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.asset_id IS DISTINCT FROM OLD.asset_id) THEN
    SELECT * INTO thing FROM asset WHERE id = NEW.asset_id FOR SHARE;
    IF NOT FOUND OR thing.deleted_at IS NOT NULL OR thing.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'flag_asset_missing';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_equipment_flag_rules BEFORE INSERT OR UPDATE ON equipment_flag
  FOR EACH ROW EXECUTE FUNCTION hum_equipment_flag_rules();

SELECT hum_attach_record_table('equipment_flag');

-- A photo's bytes never reach the audit trail; the flag's entries show its id.
CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    WHEN 'site_ai_setting' THEN ARRAY['secret', 'secret_last4']
    WHEN 'equipment_flag_photo' THEN ARRAY['data']
    ELSE ARRAY[]::text[]
  END
$$;
