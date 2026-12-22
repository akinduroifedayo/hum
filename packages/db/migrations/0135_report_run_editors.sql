-- Results prepared from a draft or a past version of a saved report (#1291)
-- are only for people who may edit it now, like the drafts and versions
-- themselves. Other results are for anyone who may open the report.
ALTER TABLE report_run ADD COLUMN editors_only boolean NOT NULL DEFAULT false;

-- Whether a person may read a run, or be told about it, now. Whether they may
-- read its site is checked apart.
CREATE FUNCTION hum_report_run_open(wanted uuid, reader uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT r.person_id = reader
    AND (r.report_id IS NULL
      OR CASE WHEN r.editors_only
           THEN coalesce(hum_report_access(r.report_id, reader)
                         IN ('owner', 'editor'), false)
           ELSE hum_report_access(r.report_id, reader) IS NOT NULL
         END)
  FROM report_run r
  WHERE r.id = wanted
$$;

-- An earlier run of a saved report doesn't say whether it came from a draft,
-- or whether its person lost the report since. Its results end, and what is
-- left of it is for editors.
SELECT set_config('hum.actor', 'system:reports', true);
SELECT set_config('hum.source', 'hum', true);
UPDATE report_run
SET editors_only = true,
    state = CASE state WHEN 'ready' THEN 'expired'
                       WHEN 'running' THEN 'failed' ELSE state END,
    finished_at = coalesce(finished_at, clock_timestamp()),
    content = NULL
WHERE report_id IS NOT NULL;
