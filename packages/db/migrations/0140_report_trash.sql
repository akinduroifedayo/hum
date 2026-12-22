-- A deleted report waits in its owner's trash (#1293). `hum_report_access`
-- already hides it from everyone; its results also end for good, so restoring
-- it brings none of them back.
CREATE FUNCTION hum_end_trashed_report_runs() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  PERFORM set_config('hum.actor', 'system:reports', true),
          set_config('hum.source', 'hum', true),
          set_config('hum.actor_role', '', true),
          set_config('hum.actor_company_role', '', true);
  UPDATE report_run
  SET state = CASE state WHEN 'ready' THEN 'expired' ELSE 'failed' END,
      finished_at = coalesce(finished_at, clock_timestamp()),
      content = NULL
  WHERE report_id = NEW.id AND state IN ('running', 'ready');
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_z_end_trashed_report_runs
  AFTER UPDATE OF deleted_at ON report
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION hum_end_trashed_report_runs();
