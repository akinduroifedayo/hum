-- Scheduled links to a live report (#1299). Private like 0127's tables, so
-- these stay out of SYNC_REGISTRY and the site's audit list; the audit trail
-- still records every change.

-- `sender_id` is the owner who last started it. It runs only while that
-- person owns the report and reads the site, and `next_run_at` is set exactly
-- while it runs.
CREATE TABLE report_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  report_id uuid NOT NULL,
  sender_id uuid NOT NULL REFERENCES person (id),
  cadence jsonb NOT NULL CHECK (jsonb_typeof(cadence) = 'object'),
  run_time text NOT NULL CHECK (run_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  recipient_ids uuid[] NOT NULL
    CHECK (cardinality(recipient_ids) BETWEEN 1 AND 50),
  ai_summary boolean NOT NULL,
  next_run_at timestamptz,
  paused text CHECK (paused IN ('person', 'report_deleted', 'owner_lost')),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_schedule_at_site UNIQUE (id, site_id),
  CONSTRAINT report_schedule_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id),
  CONSTRAINT report_schedule_runs
    CHECK ((paused IS NULL) = (next_run_at IS NOT NULL))
);
CREATE INDEX report_schedule_due ON report_schedule (next_run_at)
  WHERE next_run_at IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX report_schedule_of ON report_schedule (report_id);
CREATE INDEX report_schedule_sender ON report_schedule (sender_id)
  WHERE paused IS NULL;

-- One row per run and recipient, so a repeated run sends nothing twice.
-- `mail_delivery` holds the outcome under the same id; `skipped` is why this
-- person was never queued.
CREATE TABLE report_delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  schedule_id uuid NOT NULL,
  person_id uuid NOT NULL REFERENCES person (id),
  run_at timestamptz NOT NULL,
  skipped text CHECK (skipped IN ('no_access', 'no_email', 'no_mail')),
  retried_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_delivery_schedule
    FOREIGN KEY (schedule_id, site_id) REFERENCES report_schedule (id, site_id),
  CONSTRAINT report_delivery_once UNIQUE (schedule_id, run_at, person_id)
);

-- Hum moves a schedule on and pauses it. Starting it takes the report's owner.
CREATE FUNCTION hum_report_schedule_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  held_by uuid;
  moved text[] := ARRAY['next_run_at', 'paused'];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.report_id)
       IS DISTINCT FROM (OLD.site_id, OLD.report_id) THEN
      RAISE EXCEPTION 'report_scope_kept';
    END IF;
    IF hum_current_actor() = 'system:reports'
       AND to_jsonb(NEW) - moved = to_jsonb(OLD) - moved
       AND OLD.paused IS NULL THEN
      RETURN NEW;
    END IF;
  END IF;
  SELECT r.person_id INTO held_by FROM report r
  WHERE r.id = NEW.report_id AND r.deleted_at IS NULL;
  IF held_by::text IS DISTINCT FROM hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  IF NEW.paused IS NULL AND NEW.sender_id <> held_by THEN
    RAISE EXCEPTION 'report_schedule_sender';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_schedule_rules
  BEFORE INSERT OR UPDATE ON report_schedule
  FOR EACH ROW EXECUTE FUNCTION hum_report_schedule_rules();

-- Hum writes deliveries; the owner's only change is asking for a retry.
CREATE FUNCTION hum_report_delivery_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF hum_current_actor() <> 'system:reports' THEN
      RAISE EXCEPTION 'report_delivery_by_hum';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'retried_at' <> to_jsonb(OLD) - 'retried_at' THEN
    RAISE EXCEPTION 'report_delivery_kept';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM report_schedule s JOIN report r ON r.id = s.report_id
                 WHERE s.id = NEW.schedule_id AND r.deleted_at IS NULL
                   AND r.person_id::text = hum_current_actor()) THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_delivery_rules
  BEFORE INSERT OR UPDATE ON report_delivery
  FOR EACH ROW EXECUTE FUNCTION hum_report_delivery_rules();

-- Deleting or handing over a report, or its owner losing the site, pauses its
-- schedules and keeps their settings. Getting it back resumes nothing. Checked
-- at commit, like 0136.
CREATE FUNCTION hum_pause_report_schedules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb := to_jsonb(NEW);
  of_report uuid := CASE WHEN TG_TABLE_NAME = 'report'
    THEN (changed ->> 'id')::uuid END;
  who text := CASE WHEN TG_TABLE_NAME <> 'report'
    THEN coalesce(changed ->> 'person_id', changed ->> 'id') END;
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  PERFORM set_config('hum.actor', 'system:reports', true),
          set_config('hum.source', 'hum', true),
          set_config('hum.actor_role', '', true),
          set_config('hum.actor_company_role', '', true);
  UPDATE report_schedule s
  SET paused = CASE WHEN r.deleted_at IS NOT NULL
        THEN 'report_deleted' ELSE 'owner_lost' END,
      next_run_at = NULL
  FROM report r
  WHERE r.id = s.report_id AND s.paused IS NULL
    AND (s.report_id = of_report OR s.sender_id::text = who)
    AND (r.deleted_at IS NOT NULL OR r.person_id <> s.sender_id
      OR NOT hum_reads_site(s.site_id, s.sender_id));
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER hum_z_pause_report_schedules
  AFTER UPDATE OF person_id, deleted_at ON report
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_pause_report_schedules();
CREATE CONSTRAINT TRIGGER hum_z_pause_report_schedules
  AFTER UPDATE OF roles, deleted_at ON site_member
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_pause_report_schedules();
CREATE CONSTRAINT TRIGGER hum_z_pause_report_schedules
  AFTER UPDATE OF company_role, access_ended_at, deleted_at ON person
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_pause_report_schedules();

SELECT hum_attach_record_table('report_schedule');
SELECT hum_attach_record_table('report_delivery');
