-- The export a clean install is being restored from (#1487, Import, export and
-- restore rules 8 and 31), kept in pieces while it uploads and is checked.
--
-- It lives in a schema of its own, which the app's login can't open: a full
-- export, sync and the audit trail read only `public`. The app reaches it
-- through the hum_*_restore_upload* functions below, and each one asks for the
-- hash of the token held by the browser that sent the file. The login's name
-- isn't known here, so they stay open to any login, like
-- hum_delete_full_export_files().
--
-- A restore builds a new `public` by replaying every migration in one long
-- transaction, while another connection reads the parts of the file. So all of
-- restore_staging is made in this one block, and only the first time: a replay
-- takes no lock there and changes nothing. A later migration that touches
-- restore_staging is replayed too, and must look before it does the same way.
DO $staging$
BEGIN
IF to_regnamespace('restore_staging') IS NOT NULL THEN RETURN; END IF;

CREATE SCHEMA restore_staging;
REVOKE ALL ON SCHEMA restore_staging FROM PUBLIC;

CREATE TABLE restore_staging.upload (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  state text NOT NULL DEFAULT 'accepting'
    CHECK (state IN ('accepting', 'finalized', 'claimed', 'stopped', 'expired')),
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 9007199254740991),
  -- Every part has this size but the last. restore_staging.room() counts on the least.
  part_bytes integer NOT NULL CHECK (part_bytes BETWEEN 65536 AND 1048576),
  received bigint NOT NULL DEFAULT 0 CHECK (received BETWEEN 0 AND byte_size),
  -- The latest claim. Each has its own id, so an end meant for an earlier one
  -- can't touch it.
  claim_id uuid UNIQUE,
  -- When a file nobody claimed goes, and then when its ended row does.
  expires_at timestamptz NOT NULL,
  CHECK (state <> 'accepting' OR received < byte_size),
  CHECK (state NOT IN ('finalized', 'claimed') OR received = byte_size),
  CHECK (state <> 'claimed' OR claim_id IS NOT NULL)
);
-- One restore at a time.
CREATE UNIQUE INDEX upload_one_claimed ON restore_staging.upload (state)
  WHERE state = 'claimed';

CREATE TABLE restore_staging.upload_part (
  upload_id uuid NOT NULL REFERENCES restore_staging.upload (id),
  part_index integer NOT NULL CHECK (part_index >= 0),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 1048576),
  PRIMARY KEY (upload_id, part_index)
);
-- As for full_export_part (0163).
ALTER TABLE restore_staging.upload_part ALTER COLUMN data SET STORAGE EXTERNAL;
ALTER TABLE restore_staging.upload_part SET (
  autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 1,
  toast.autovacuum_vacuum_scale_factor = 0, toast.autovacuum_vacuum_threshold = 1
);

-- The most room `bytes` of parts take on disk, with their index and page overhead.
CREATE FUNCTION restore_staging.room(bytes numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$ SELECT ceil(bytes * 17 / 16) + 1048576 $$;

-- Why this install takes no upload now, or null.
CREATE FUNCTION restore_staging.closed() RETURNS text
LANGUAGE sql VOLATILE AS $$
  SELECT CASE
    WHEN EXISTS (SELECT FROM public.organisation) THEN 'already_set_up'
    WHEN EXISTS (SELECT FROM restore_staging.upload WHERE state = 'claimed') THEN 'restoring'
  END
$$;

-- Holds off first run (SETUP_LOCK in auth.ts) to the end of the transaction.
-- It looks first, so nobody waits behind a restore that holds the lock.
CREATE FUNCTION restore_staging.enter(alone boolean) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  refused text := restore_staging.closed();
BEGIN
  IF refused IS NOT NULL THEN RETURN refused; END IF;
  IF alone THEN PERFORM pg_advisory_xact_lock(6400064);
  ELSE PERFORM pg_advisory_xact_lock_shared(6400064);
  END IF;
  RETURN restore_staging.closed();
END;
$$;

-- Why an upload can't be used, or null.
CREATE FUNCTION restore_staging.ended(u restore_staging.upload) RETURNS text
LANGUAGE sql VOLATILE AS $$
  SELECT CASE
    WHEN u.id IS NULL THEN 'unknown'
    WHEN u.state IN ('stopped', 'expired') THEN u.state
    WHEN u.state <> 'claimed' AND u.expires_at <= clock_timestamp() THEN 'expired'
  END
$$;

CREATE FUNCTION restore_staging.answer(refused text, u restore_staging.upload) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN refused IS NULL THEN jsonb_build_object(
    'id', u.id, 'state', u.state, 'size', u.byte_size, 'part_bytes', u.part_bytes,
    'received', u.received, 'expires_at', u.expires_at, 'claim_id', u.claim_id)
  ELSE jsonb_build_object('refused', refused) END
$$;

-- The stored bytes from `at` to the end of the part they are in, at most `most`.
CREATE FUNCTION restore_staging.piece(upload uuid, at bigint, most bigint) RETURNS bytea
LANGUAGE sql STABLE AS $$
  SELECT substring(p.data FROM (at % u.part_bytes)::integer + 1
                   FOR least(most, u.part_bytes)::integer)
  FROM restore_staging.upload u
  JOIN restore_staging.upload_part p
    ON p.upload_id = u.id AND p.part_index = at / u.part_bytes
  WHERE u.id = upload
$$;

-- hum_read_restore_upload() for the app. Its body is here because PostgreSQL
-- locks the tables that a SQL function names when it makes one.
CREATE FUNCTION restore_staging.read(hash text, at bigint, most bigint) RETURNS bytea
LANGUAGE sql STABLE AS $$
  SELECT restore_staging.piece(u.id, at, most) FROM restore_staging.upload u
  WHERE u.token_hash = hash
    AND (u.state = 'claimed' OR (u.state = 'finalized' AND u.expires_at > clock_timestamp()))
$$;

-- The two ends of a claim are the owner's alone. No hum_* function calls them.
--
-- Success, inside the restore's own transaction: deletes its file, and the
-- files other browsers left. False, with nothing changed, when the claim is
-- over. DELETE and not TRUNCATE, so a reader's lock can't fail the restore.
CREATE FUNCTION restore_staging.finish(claim uuid) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  u restore_staging.upload;
BEGIN
  SELECT * INTO u FROM restore_staging.upload
  WHERE claim_id = claim AND state = 'claimed' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM restore_staging.upload_part WHERE upload_id = u.id;
  DELETE FROM restore_staging.upload WHERE id = u.id;
  PERFORM public.hum_sweep_restore_uploads();
  RETURN true;
END;
$$;

-- Failure: gives the file back to its browser for another 24 hours. It waits
-- for a restore that is still running, or whose COMMIT is. False when there is
-- no such claim: its restore finished, or the file was claimed again since.
CREATE FUNCTION restore_staging.release(claim uuid) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(6400064);
  UPDATE restore_staging.upload
  SET state = 'finalized', expires_at = clock_timestamp() + interval '24 hours'
  WHERE claim_id = claim AND state = 'claimed';
  RETURN EXISTS (SELECT FROM restore_staging.upload WHERE claim_id = claim);
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA restore_staging FROM PUBLIC;
END;
$staging$;

-- Ends files left for 24 hours, or left when first run was done another way,
-- and forgets an ended one a day later. A claimed one is the restore's.
CREATE FUNCTION hum_sweep_restore_uploads() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  WITH left_over AS (
    SELECT id FROM restore_staging.upload
    WHERE state IN ('accepting', 'finalized')
      AND (expires_at <= clock_timestamp() OR EXISTS (SELECT FROM public.organisation))
    FOR UPDATE SKIP LOCKED
  ), ended AS (
    UPDATE restore_staging.upload u
    SET state = 'expired', expires_at = clock_timestamp() + interval '24 hours'
    FROM left_over WHERE u.id = left_over.id
    RETURNING u.id
  )
  DELETE FROM restore_staging.upload_part p USING ended WHERE p.upload_id = ended.id;
  DELETE FROM restore_staging.upload WHERE id IN (
    SELECT id FROM restore_staging.upload
    WHERE state IN ('stopped', 'expired') AND expires_at <= clock_timestamp()
    FOR UPDATE SKIP LOCKED);
END;
$$;

-- Takes the lock that hum_start_restore_upload() needs, so the caller can
-- measure free room while no part is being written.
CREATE FUNCTION hum_enter_restore_upload() RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT restore_staging.enter(true)
$$;

-- `quota` bounds what staging takes on disk, deleted parts not yet vacuumed
-- included; `free` is the room left on that disk, measured since
-- hum_enter_restore_upload(); `uploads` bounds the rows.
CREATE FUNCTION hum_start_restore_upload(
  hash text, size bigint, part integer, quota bigint, free bigint, uploads integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  refused text := restore_staging.enter(true);
  u restore_staging.upload;
  still_to_come numeric;
  given_back bigint := 0;
BEGIN
  IF refused IS NOT NULL THEN RETURN restore_staging.answer(refused, u); END IF;
  PERFORM public.hum_sweep_restore_uploads();

  SELECT * INTO u FROM restore_staging.upload WHERE token_hash = hash FOR UPDATE;
  IF FOUND THEN
    refused := restore_staging.ended(u);
    IF refused IS NULL AND u.byte_size <> size THEN refused := 'conflict'; END IF;
    RETURN restore_staging.answer(refused, u);
  END IF;

  -- Gives back the room of deleted parts when this commits. No part is being
  -- written. `free` was measured before, so it doesn't have that room yet.
  IF NOT EXISTS (SELECT FROM restore_staging.upload_part) THEN
    given_back := pg_total_relation_size('restore_staging.upload_part');
    TRUNCATE restore_staging.upload_part;
    given_back := given_back - pg_total_relation_size('restore_staging.upload_part');
  END IF;
  SELECT size + coalesce(sum(byte_size - received), 0) INTO still_to_come
  FROM restore_staging.upload WHERE state = 'accepting';
  IF restore_staging.room(still_to_come) > least(
       free + given_back, quota - pg_total_relation_size('restore_staging.upload_part'))
     OR (SELECT count(*) FROM restore_staging.upload) >= uploads
  THEN
    RETURN restore_staging.answer('no_room', u);
  END IF;

  INSERT INTO restore_staging.upload (token_hash, byte_size, part_bytes, expires_at)
  VALUES (hash, size, part, clock_timestamp() + interval '24 hours') RETURNING * INTO u;
  RETURN restore_staging.answer(NULL, u);
END;
$$;

CREATE FUNCTION hum_restore_upload_status(hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  u restore_staging.upload;
BEGIN
  SELECT * INTO u FROM restore_staging.upload WHERE token_hash = hash;
  RETURN restore_staging.answer(
    CASE WHEN EXISTS (SELECT FROM public.organisation) THEN 'already_set_up'
         ELSE restore_staging.ended(u) END, u);
END;
$$;

-- Stores the part that starts at `at`. The same part again changes nothing.
CREATE FUNCTION hum_append_restore_upload(hash text, at bigint, bytes bytea) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  refused text := restore_staging.enter(false);
  u restore_staging.upload;
BEGIN
  IF refused IS NULL THEN
    SELECT * INTO u FROM restore_staging.upload WHERE token_hash = hash FOR UPDATE;
    refused := restore_staging.ended(u);
  END IF;
  IF refused IS NOT NULL THEN RETURN restore_staging.answer(refused, u); END IF;

  IF at < 0 OR at >= u.byte_size OR at % u.part_bytes <> 0
     OR octet_length(bytes) <> least(u.part_bytes, u.byte_size - at)
  THEN
    RETURN restore_staging.answer('invalid', u);
  ELSIF at > u.received THEN
    RETURN restore_staging.answer('offset', u) || jsonb_build_object('received', u.received);
  ELSIF at < u.received THEN
    RETURN restore_staging.answer(CASE WHEN bytes IS DISTINCT FROM
      restore_staging.piece(u.id, at, u.part_bytes) THEN 'conflict' END, u);
  END IF;

  INSERT INTO restore_staging.upload_part (upload_id, part_index, data)
  VALUES (u.id, at / u.part_bytes, bytes);
  UPDATE restore_staging.upload SET
    received = at + octet_length(bytes),
    state = CASE WHEN at + octet_length(bytes) = byte_size THEN 'finalized' ELSE state END,
    expires_at = clock_timestamp() + interval '24 hours'
  WHERE id = u.id RETURNING * INTO u;
  RETURN restore_staging.answer(NULL, u);
END;
$$;

CREATE FUNCTION hum_stop_restore_upload(hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  u restore_staging.upload;
BEGIN
  SELECT * INTO u FROM restore_staging.upload WHERE token_hash = hash;
  IF NOT FOUND THEN RETURN restore_staging.answer('unknown', u); END IF;
  -- Any file is a restore's to delete while one runs. Nobody waits for that.
  IF restore_staging.closed() = 'restoring' THEN
    RETURN restore_staging.answer('restoring', u);
  END IF;
  SELECT * INTO u FROM restore_staging.upload WHERE id = u.id FOR UPDATE;
  IF u.state = 'claimed' THEN RETURN restore_staging.answer('restoring', u);
  ELSIF u.state IN ('accepting', 'finalized') THEN
    DELETE FROM restore_staging.upload_part WHERE upload_id = u.id;
    UPDATE restore_staging.upload
    SET state = 'stopped', expires_at = clock_timestamp() + interval '24 hours'
    WHERE id = u.id RETURNING * INTO u;
  END IF;
  RETURN restore_staging.answer(NULL, u);
END;
$$;

-- Gives the finished file to the restore. Asking again gives the same answer.
CREATE FUNCTION hum_claim_restore_upload(hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  refused text := restore_staging.enter(true);
  u restore_staging.upload;
BEGIN
  IF refused IS NOT NULL THEN
    -- Without a row lock, which would hide the file from a restore's sweep.
    SELECT * INTO u FROM restore_staging.upload
    WHERE token_hash = hash AND state = 'claimed' AND refused = 'restoring';
    RETURN restore_staging.answer(CASE WHEN NOT FOUND THEN refused END, u);
  END IF;
  SELECT * INTO u FROM restore_staging.upload WHERE token_hash = hash FOR UPDATE;
  refused := coalesce(restore_staging.ended(u),
    CASE WHEN u.state = 'accepting' THEN 'incomplete' END);
  IF refused IS NULL THEN
    UPDATE restore_staging.upload SET state = 'claimed', claim_id = gen_random_uuid()
    WHERE id = u.id RETURNING * INTO u;
  END IF;
  RETURN restore_staging.answer(refused, u);
END;
$$;

CREATE FUNCTION hum_read_restore_upload(hash text, at bigint, most bigint) RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT restore_staging.read(hash, at, most)
$$;
