-- A report run ends for good when its person loses the site or the report,
-- even if they get it back at once (#1267). Checked at commit, so a change
-- that leaves them able to read keeps their results.

-- Whether a person may read a site's records now: readSiteRecords in
-- packages/session/src/roles.ts, held as access.ts reads it.
CREATE FUNCTION hum_reads_site(wanted uuid, reader uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM person p
    JOIN site s ON s.id = wanted AND s.organisation_id = p.organisation_id
      AND s.deleted_at IS NULL
    WHERE p.id = reader AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
      AND (p.company_role <> 'Requester'
        OR EXISTS (SELECT 1 FROM site_member m
                   WHERE m.site_id = s.id AND m.person_id = p.id::text
                     AND m.deleted_at IS NULL
                     AND NOT m.roles <@ ARRAY['Requester']::text[])))
$$;

CREATE FUNCTION hum_end_unreadable_report_runs() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb := to_jsonb(NEW);
  who text := coalesce(changed ->> 'person_id', changed ->> 'id');
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  PERFORM set_config('hum.actor', 'system:reports', true),
          set_config('hum.source', 'hum', true),
          set_config('hum.actor_role', '', true),
          set_config('hum.actor_company_role', '', true);
  UPDATE report_run r
  SET state = CASE r.state WHEN 'ready' THEN 'expired' ELSE 'failed' END,
      finished_at = coalesce(r.finished_at, clock_timestamp()),
      content = NULL
  WHERE r.person_id::text = who AND r.state IN ('running', 'ready')
    AND (NOT hum_reads_site(r.site_id, r.person_id)
      OR (r.report_id IS NOT NULL
        AND hum_report_access(r.report_id, r.person_id) IS NULL));
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER UPDATE OF roles, deleted_at ON site_member
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_end_unreadable_report_runs();
CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER UPDATE OF company_role, access_ended_at, deleted_at ON person
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_end_unreadable_report_runs();
CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER UPDATE OF access, deleted_at ON report_grant
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_end_unreadable_report_runs();
