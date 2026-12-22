-- 0149's rule, except that a report pin (#1293) may become a standalone widget
-- or follow another report, while every report involved is open to its person.
-- It keeps its id, so every layout that places it still does. Nothing else a
-- pin is made of can change.
CREATE OR REPLACE FUNCTION hum_home_pin_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_pin_not_owner';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.person_id, NEW.backlog_view_id,
        NEW.pm_compliance_view_id, NEW.copied_name, NEW.copied_settings)
       IS DISTINCT FROM (OLD.site_id, OLD.person_id, OLD.backlog_view_id,
        OLD.pm_compliance_view_id, OLD.copied_name, OLD.copied_settings) THEN
      RAISE EXCEPTION 'home_pin_kept';
    END IF;
    IF (NEW.report_id, NEW.report_chart_id)
       IS DISTINCT FROM (OLD.report_id, OLD.report_chart_id) THEN
      IF OLD.report_id IS NULL OR OLD.deleted_at IS NOT NULL
         OR NEW.report_id IS NOT DISTINCT FROM OLD.report_id
         OR (NEW.report_id IS NULL AND NEW.widget IS NULL) THEN
        RAISE EXCEPTION 'home_pin_kept';
      END IF;
      IF hum_report_access(OLD.report_id, OLD.person_id) IS NULL
         OR (NEW.report_id IS NOT NULL
           AND hum_report_access(NEW.report_id, NEW.person_id) IS NULL) THEN
        RAISE EXCEPTION 'home_pin_report_not_open';
      END IF;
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
