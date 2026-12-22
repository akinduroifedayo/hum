ALTER TABLE report_run
  ADD COLUMN IF NOT EXISTS from_home boolean NOT NULL DEFAULT false;

SELECT set_config('hum.actor', 'system:reports', true),
       set_config('hum.source', 'hum', true);

UPDATE report_run
SET from_home = true
WHERE NOT from_home AND cardinality(home_report_ids) > 0;

ALTER TABLE report_run DROP CONSTRAINT IF EXISTS report_run_from_home;
ALTER TABLE report_run
  ADD CONSTRAINT report_run_from_home
    CHECK (CASE WHEN from_home THEN report_id IS NULL
                ELSE home_report_ids = '{}' END);
