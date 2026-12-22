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

-- Whether a run was started from Home, and the reports it drew from there.
-- `report_id` stays the one report a run is of; a run is open only while every
-- report behind it is.
ALTER TABLE report_run
  ADD COLUMN from_home boolean NOT NULL DEFAULT false,
  ADD COLUMN home_report_ids uuid[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT report_run_from_home
    CHECK (CASE WHEN from_home THEN report_id IS NULL
                ELSE home_report_ids = '{}' END);

-- Whether every one of these reports is open to a person now; nulls are none.
CREATE FUNCTION hum_reports_open(wanted uuid[], reader uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM unnest(wanted) AS source(id)
    WHERE source.id IS NOT NULL
      AND hum_report_access(source.id, reader) IS NULL)
$$;

-- 0135's rule, now for every report behind a run.
CREATE OR REPLACE FUNCTION hum_report_run_open(wanted uuid, reader uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT r.person_id = reader
    AND hum_reports_open(r.home_report_ids, reader)
    AND (r.report_id IS NULL
      OR CASE WHEN r.editors_only
           THEN coalesce(hum_report_access(r.report_id, reader)
                         IN ('owner', 'editor'), false)
           ELSE hum_report_access(r.report_id, reader) IS NOT NULL
         END)
  FROM report_run r
  WHERE r.id = wanted
$$;

-- 0139's rule, now for every report behind a run.
CREATE OR REPLACE FUNCTION hum_end_unreadable_report_runs() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb := to_jsonb(NEW);
  transferred boolean := TG_TABLE_NAME = 'report';
  shared uuid := (CASE WHEN TG_TABLE_NAME = 'report' THEN changed ->> 'id'
                       ELSE changed ->> 'report_id' END)::uuid;
  who text[] := ARRAY[coalesce(changed ->> 'person_id', changed ->> 'id')];
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  -- A starting run holds its person, then its reports. A change to a report's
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
    AND CASE WHEN shared IS NULL
             THEN r.person_id::text = ANY (who)
               OR r.report_id IN (SELECT owned.id FROM report owned
                                  WHERE owned.person_id::text = ANY (who))
             ELSE shared = ANY (array_append(r.home_report_ids, r.report_id)) END
    AND ((transferred AND r.editors_only)
      OR NOT (hum_reads_site(r.site_id, r.person_id)
        AND hum_report_run_open(r.id, r.person_id)));
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;

-- 0140's rule, now for every report behind a run.
CREATE OR REPLACE FUNCTION hum_end_trashed_report_runs() RETURNS trigger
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
  WHERE NEW.id = ANY (array_append(home_report_ids, report_id))
    AND state IN ('running', 'ready');
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;
