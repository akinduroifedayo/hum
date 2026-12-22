-- 0136's rule over every way to lose a run (#1289, #1291): a block, a crew's,
-- role's or site's grant, leaving a crew, a crew archived, and an editor made
-- a viewer, which ends only what editors may read. Giving the access back
-- brings no results back.
CREATE OR REPLACE FUNCTION hum_end_unreadable_report_runs() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb := to_jsonb(NEW);
  shared uuid := (changed ->> 'report_id')::uuid;
  who text[] := ARRAY[coalesce(changed ->> 'person_id', changed ->> 'id')];
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  -- A starting run holds its person, then its report. A change to a report's
  -- sharing already holds the report, so it must not wait for the person too.
  IF shared IS NULL THEN
    IF TG_TABLE_NAME = 'site_crew' THEN
      who := ARRAY(SELECT jsonb_array_elements_text(to_jsonb(OLD) -> 'member_ids'));
    END IF;
    PERFORM 1 FROM person p WHERE p.id::text = ANY (who)
    ORDER BY p.id FOR NO KEY UPDATE;
  END IF;
  PERFORM set_config('hum.actor', 'system:reports', true),
          set_config('hum.source', 'hum', true),
          set_config('hum.actor_role', '', true),
          set_config('hum.actor_company_role', '', true);
  UPDATE report_run r
  SET state = CASE r.state WHEN 'ready' THEN 'expired' ELSE 'failed' END,
      finished_at = coalesce(r.finished_at, clock_timestamp()),
      content = NULL
  WHERE r.state IN ('running', 'ready')
    AND CASE WHEN shared IS NULL THEN r.person_id::text = ANY (who)
             ELSE r.report_id = shared END
    AND NOT (hum_reads_site(r.site_id, r.person_id)
      AND hum_report_run_open(r.id, r.person_id));
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER INSERT OR UPDATE OF deleted_at ON report_block
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_end_unreadable_report_runs();
CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER UPDATE OF access, deleted_at ON report_audience
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_end_unreadable_report_runs();
CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER UPDATE OF member_ids, archived_at, deleted_at ON site_crew
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_end_unreadable_report_runs();
