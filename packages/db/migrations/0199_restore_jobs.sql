-- The order to restore an uploaded export, and how far it is (#1487, Import,
-- export and restore rules 8 and 31).
--
-- The app's login gives the order and reads the progress through the hum_*
-- functions below, for the hash of the browser's token. The
-- owner's own process carries it out (apps/server/src/restore-runner.ts). The
-- order sits in restore_staging, which the app can't open and a full export,
-- sync and the audit trail never read.
--
-- A restore replays this file while it runs, so as in 0180 all of
-- restore_staging's part is made once, and the functions in `public` are
-- PL/pgSQL, which locks no table that it names until it runs. A variable of a
-- table's type would open that table at once, so theirs are plain records.
DO $jobs$
BEGIN
IF to_regclass('restore_staging.job') IS NOT NULL THEN RETURN; END IF;

CREATE TABLE restore_staging.job (
  -- The restore_completion row that this try writes.
  restore_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id uuid NOT NULL UNIQUE,
  claim_id uuid NOT NULL,
  -- Null once that browser has taken its login.
  browser_hash text,
  person_id uuid NOT NULL,
  -- Gone as soon as the restore starts: a restore that stops needs a new order.
  password_hash text,
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued', 'running', 'stopped', 'complete')),
  organisation text,
  progress jsonb,
  reason text CHECK (reason IN ('no_room', 'interrupted', 'failed')),
  needed_bytes bigint,
  completed_at timestamptz,
  CHECK ((password_hash IS NOT NULL) = (state = 'queued')),
  CHECK ((reason IS NOT NULL) = (state = 'stopped')),
  CHECK ((completed_at IS NOT NULL) = (state = 'complete')),
  CHECK (browser_hash IS NOT NULL OR state = 'complete')
);
CREATE UNIQUE INDEX job_one_active ON restore_staging.job ((true))
  WHERE state IN ('queued', 'running');

-- Whether the owner's process takes orders. It holds this lock (TAKES_ORDERS)
-- on the connection that restores, so PostgreSQL gives it up only once that
-- connection's last transaction is over. It takes the lock after it ended the
-- orders that an earlier process left, so an order that is under way while
-- this is true is its own. A lock the app takes doesn't count.
CREATE FUNCTION restore_staging.runner_alive() RETURNS boolean
LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (
    SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid)
    WHERE l.locktype = 'advisory' AND l.granted
      AND l.classid = 0 AND l.objid = 6400200 AND l.objsubid = 1
      AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND a.usename = current_user)
$$;

REVOKE ALL ON restore_staging.job FROM PUBLIC;
REVOKE ALL ON FUNCTION restore_staging.runner_alive() FROM PUBLIC;
END;
$jobs$;

-- Whether a restore could be ordered now. For the app, before a file is sent.
CREATE FUNCTION hum_restore_available() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RETURN restore_staging.runner_alive();
END;
$$;

-- Claims the file and records the order, or says why not. Null is yes, also
-- for the same browser and file again while that order is under way. It looks
-- for the owner's process under the lock that enter() takes and holds to the
-- end. A new process ends old orders under that lock as well, so it finds
-- every order that was made for the one before.
CREATE FUNCTION hum_enqueue_restore_job(
  hash text, file uuid, person uuid, password text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  refused text := restore_staging.enter(true);
  j record;
  claim jsonb;
BEGIN
  IF refused = 'already_set_up' THEN RETURN refused; END IF;
  IF NOT restore_staging.runner_alive() THEN RETURN 'unavailable'; END IF;
  IF refused IS NOT NULL THEN
    SELECT * INTO j FROM restore_staging.job WHERE state IN ('queued', 'running');
    RETURN CASE WHEN j.browser_hash = hash AND j.upload_id = file THEN NULL
                ELSE refused END;
  END IF;
  IF password IS NULL OR password !~ '^scrypt\$' THEN
    RAISE EXCEPTION 'a restore order holds a hash, never a password';
  END IF;
  -- The file that was checked, and not a later one with the same token.
  IF EXISTS (SELECT FROM restore_staging.upload WHERE token_hash = hash AND id <> file) THEN
    RETURN 'conflict';
  END IF;
  claim := public.hum_claim_restore_upload(hash);
  IF claim ? 'refused' THEN RETURN claim ->> 'refused'; END IF;

  DELETE FROM restore_staging.job old
  WHERE old.upload_id = file
     OR NOT EXISTS (SELECT FROM restore_staging.upload u WHERE u.id = old.upload_id);
  INSERT INTO restore_staging.job (upload_id, claim_id, browser_hash, person_id, password_hash)
  VALUES (file, (claim ->> 'claim_id')::uuid, hash, person, password);
  RETURN NULL;
END;
$$;

-- Asked before every request of first run. While a restore runs it reads
-- nothing outside restore_staging, locks no row and waits for nothing.
CREATE FUNCTION hum_restore_job_progress(hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  -- Asked before the order is read. With nobody there, what the order says
  -- then is how its last restore ended, and one that hasn't ended never starts.
  alive boolean := restore_staging.runner_alive();
  j record;
  mine boolean;
BEGIN
  SELECT * INTO j FROM restore_staging.job
  WHERE state <> 'stopped' OR browser_hash = hash
  ORDER BY state = 'stopped' LIMIT 1;
  mine := coalesce(j.browser_hash = hash, false);
  IF j.state = 'complete' THEN
    RETURN jsonb_build_object('state', 'complete');
  ELSIF j.state IN ('queued', 'running') AND alive THEN
    RETURN jsonb_build_object(
      'state', 'restoring', 'mine', mine,
      'organisation', CASE WHEN mine THEN j.organisation END,
      'completed', coalesce(j.progress -> 'completed', '0'),
      'total', coalesce(j.progress -> 'total', '0'),
      'groups', CASE WHEN mine THEN j.progress -> 'groups' END);
  ELSIF NOT mine THEN
    RETURN jsonb_build_object('state', 'idle');
  END IF;
  RETURN jsonb_build_object(
    'state', 'stopped', 'reason', coalesce(j.reason, 'interrupted'),
    'needed_bytes', j.needed_bytes,
    'can_retry', NOT EXISTS (SELECT FROM public.organisation) AND EXISTS (
      SELECT FROM restore_staging.upload u WHERE u.id = j.upload_id
        AND (u.state = 'claimed' OR (u.state = 'finalized' AND u.expires_at > clock_timestamp()))));
END;
$$;

-- The Admin to sign in, once, for the browser that ordered the restore, and
-- for no longer than its cookie lives (COOKIE_MAX_AGE in restore-setup-routes.ts).
CREATE FUNCTION hum_take_restore_login(hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  person uuid;
BEGIN
  UPDATE restore_staging.job SET browser_hash = NULL
  WHERE state = 'complete' AND browser_hash = hash
    AND completed_at > clock_timestamp() - interval '48 hours'
  RETURNING person_id INTO person;
  RETURN person;
END;
$$;
