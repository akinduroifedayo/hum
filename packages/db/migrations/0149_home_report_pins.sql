-- Home pins linked to a published report (#1277). A pin keeps which report and
-- chart it follows and its person's own `filters`, never the report's name or
-- content, so nothing is left to show once the report isn't open to them.
ALTER TABLE home_pin
  ADD COLUMN report_id uuid,
  ADD COLUMN report_chart_id uuid,
  DROP CONSTRAINT home_pin_one_source,
  ADD CONSTRAINT home_pin_one_source
    CHECK (num_nonnulls(backlog_view_id, pm_compliance_view_id, widget,
      report_id) = 1),
  ADD CONSTRAINT home_pin_report_at
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id),
  ADD CONSTRAINT home_pin_report_whole
    CHECK ((report_id IS NULL) = (report_chart_id IS NULL)
      AND (report_id IS NULL OR copied_name IS NULL));

CREATE OR REPLACE FUNCTION hum_home_pin_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_pin_not_owner';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.person_id, NEW.backlog_view_id,
        NEW.pm_compliance_view_id, NEW.copied_name, NEW.copied_settings,
        NEW.report_id, NEW.report_chart_id)
       IS DISTINCT FROM (OLD.site_id, OLD.person_id, OLD.backlog_view_id,
        OLD.pm_compliance_view_id, OLD.copied_name, OLD.copied_settings,
        OLD.report_id, OLD.report_chart_id) THEN
      RAISE EXCEPTION 'home_pin_kept';
    END IF;
  ELSIF NEW.report_id IS NOT NULL THEN
    IF hum_report_access(NEW.report_id, NEW.person_id) IS NULL THEN
      RAISE EXCEPTION 'home_pin_report_not_open';
    END IF;
  ELSIF NEW.widget IS NULL AND NOT EXISTS (
    SELECT 1 FROM backlog_view v
    WHERE v.id = NEW.backlog_view_id
      AND v.site_id = NEW.site_id AND v.person_id = NEW.person_id
    UNION ALL
    SELECT 1 FROM pm_compliance_view v
    WHERE v.id = NEW.pm_compliance_view_id
      AND v.site_id = NEW.site_id AND v.person_id = NEW.person_id
  ) THEN
    RAISE EXCEPTION 'home_pin_source_not_owned';
  END IF;
  RETURN NEW;
END;
$$;

-- The reports a run of Home drew from. `report_id` stays the one report a run
-- is of; a run is open only while every report behind it is.
ALTER TABLE report_run
  ADD COLUMN home_report_ids uuid[] NOT NULL DEFAULT '{}';

-- Whether every one of these reports is open to a person now; nulls are none.
CREATE FUNCTION hum_reports_open(wanted uuid[], reader uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM unnest(wanted) AS source(id)
    WHERE source.id IS NOT NULL
      AND hum_report_access(source.id, reader) IS NULL)
$$;

-- As in 0136, now for every report behind a run, and when one is taken down.
CREATE OR REPLACE FUNCTION hum_end_unreadable_report_runs() RETURNS trigger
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
  WHERE r.state IN ('running', 'ready')
    AND CASE WHEN TG_TABLE_NAME = 'report'
      THEN (changed ->> 'id')::uuid = ANY (array_append(r.home_report_ids, r.report_id))
      ELSE r.person_id::text = who END
    AND (NOT hum_reads_site(r.site_id, r.person_id)
      OR NOT hum_reports_open(
        array_append(r.home_report_ids, r.report_id), r.person_id));
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER UPDATE OF deleted_at ON report
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_end_unreadable_report_runs();
