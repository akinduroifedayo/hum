-- 0199 was published twice under one name. A database that has the first one
-- lacks hum_restore_available() and looks for the owner's process under another
-- lock, so a restore would stay unavailable there and nobody would see why.
-- This gives both the functions of the second, word for word: a restore compares
-- them with the ones that its replay makes.
--
-- Each function is replaced only where it is the first one's. So a replay beside
-- a restore finds everything right, and locks and changes nothing.
DO $upgrade$
BEGIN
IF EXISTS (
  SELECT FROM pg_proc WHERE pronamespace = to_regnamespace('restore_staging')
    AND proname = 'runner_alive' AND prosrc LIKE '%6400199%')
THEN
CREATE OR REPLACE FUNCTION restore_staging.runner_alive() RETURNS boolean
LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (
    SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid)
    WHERE l.locktype = 'advisory' AND l.granted
      AND l.classid = 0 AND l.objid = 6400200 AND l.objsubid = 1
      AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND a.usename = current_user)
$$;
END IF;

IF to_regprocedure('hum_restore_available()') IS NULL THEN
CREATE FUNCTION hum_restore_available() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RETURN restore_staging.runner_alive();
END;
$$;

CREATE OR REPLACE FUNCTION hum_restore_job_progress(hash text) RETURNS jsonb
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
END IF;
END;
$upgrade$;
