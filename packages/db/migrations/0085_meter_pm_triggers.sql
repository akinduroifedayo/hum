-- Meter and whichever-comes-first triggers on asset PMs (#519). A PM has a
-- time trigger, a meter trigger, or both; each is whole or absent.
ALTER TABLE pm
  ALTER COLUMN interval_days DROP NOT NULL,
  ALTER COLUMN start_on DROP NOT NULL,
  ALTER COLUMN lead_days DROP NOT NULL,
  ADD COLUMN meter_id uuid,
  ADD COLUMN meter_interval double precision
    CHECK (meter_interval > 0 AND meter_interval < 'Infinity'),
  ADD COLUMN start_reading double precision
    CHECK (start_reading >= 0 AND start_reading < 'Infinity'),
  ADD COLUMN meter_lead_percent integer NOT NULL DEFAULT 10
    CHECK (meter_lead_percent BETWEEN 0 AND 99),
  ADD COLUMN next_due_reading double precision,
  -- The meter's rollover adjustment this PM's points are already shifted by.
  ADD COLUMN meter_adjustment double precision NOT NULL DEFAULT 0,
  ADD COLUMN last_completed_at timestamptz,
  ADD FOREIGN KEY (site_id, meter_id) REFERENCES meter(site_id, id),
  ADD CONSTRAINT pm_time_trigger_whole CHECK (
    (interval_days IS NULL) = (start_on IS NULL) AND (start_on IS NULL) = (lead_days IS NULL)),
  ADD CONSTRAINT pm_meter_trigger_whole CHECK (
    (meter_id IS NULL) = (meter_interval IS NULL) AND (meter_interval IS NULL) = (start_reading IS NULL)),
  ADD CONSTRAINT pm_has_trigger CHECK (interval_days IS NOT NULL OR meter_id IS NOT NULL);
CREATE INDEX pm_meter ON pm(site_id, meter_id) WHERE meter_id IS NOT NULL AND deleted_at IS NULL;

CREATE FUNCTION hum_pm_meter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.meter_id IS NOT NULL
    AND (TG_OP = 'INSERT' OR (NEW.meter_id, NEW.asset_id) IS DISTINCT FROM (OLD.meter_id, OLD.asset_id))
    AND NOT EXISTS (SELECT 1 FROM meter m WHERE m.site_id = NEW.site_id AND m.id = NEW.meter_id
                    AND m.asset_id = NEW.asset_id AND m.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'pm_meter_not_on_asset';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_meter BEFORE INSERT OR UPDATE ON pm
  FOR EACH ROW EXECUTE FUNCTION hum_pm_meter();

-- 0083's, clearing the next due reading too.
CREATE OR REPLACE FUNCTION hum_pm_import_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('hum.source', true) = 'import' AND NEW.copied_from_type_id IS NULL THEN
    NEW.switched_off := true;
    NEW.switched_off_reason := 'import';
    NEW.schedule := NULL;
    NEW.next_due_on := NULL;
    NEW.next_due_reading := NULL;
    NEW.next_check_on := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- A PM work order is due on a date, at a reading, or both, each with its window.
ALTER TABLE work_order
  ADD COLUMN pm_due_reading double precision,
  ADD COLUMN pm_tolerance_reading double precision,
  DROP CONSTRAINT work_order_pm_shape,
  ADD CONSTRAINT work_order_pm_shape CHECK (
    (pm_id IS NULL AND pm_cycle_index IS NULL AND pm_due_on IS NULL AND pm_due_reading IS NULL
      AND pm_version IS NULL AND pm_tolerance_days IS NULL AND pm_tolerance_reading IS NULL
      AND NOT pm_cycle_ended)
    OR (pm_id IS NOT NULL AND pm_cycle_index IS NOT NULL AND pm_cycle_index > 0
      AND pm_version IS NOT NULL AND pm_version > 0 AND work_type = 'preventive'
      AND (pm_due_on IS NOT NULL OR pm_due_reading IS NOT NULL)
      AND (pm_due_on IS NULL) = (pm_tolerance_days IS NULL)
      AND (pm_due_reading IS NULL) = (pm_tolerance_reading IS NULL)
      AND coalesce(pm_tolerance_days >= 0, true) AND coalesce(pm_tolerance_reading >= 0, true))
  );

-- 0064's origin stamp. A late-confirmed reading, rollover or replacement
-- moves an open order's due reading (`hum.pm_due_move` names the work
-- order); nothing else about where the order came from changes.
CREATE OR REPLACE FUNCTION hum_work_order_pm_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  applying boolean := TG_OP = 'UPDATE'
    AND coalesce(current_setting('hum.pm_apply', true), '') = NEW.id::text;
  moving boolean := TG_OP = 'UPDATE'
    AND coalesce(current_setting('hum.pm_due_move', true), '') = NEW.id::text;
BEGIN
  IF TG_OP = 'UPDATE' AND
    (NEW.pm_id, NEW.pm_cycle_index, NEW.pm_due_on, NEW.pm_tolerance_days, NEW.pm_tolerance_reading)
    IS DISTINCT FROM
    (OLD.pm_id, OLD.pm_cycle_index, OLD.pm_due_on, OLD.pm_tolerance_days, OLD.pm_tolerance_reading)
  THEN
    RAISE EXCEPTION 'work_order_pm_origin_fixed';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.pm_due_reading IS DISTINCT FROM OLD.pm_due_reading
    AND (NOT moving OR OLD.pm_due_reading IS NULL OR NEW.pm_due_reading IS NULL
         OR OLD.pm_cycle_ended)
  THEN
    RAISE EXCEPTION 'work_order_pm_origin_fixed';
  END IF;
  IF TG_OP = 'UPDATE' AND
    (NEW.pm_version, NEW.pm_version_id, NEW.planned_parts)
    IS DISTINCT FROM (OLD.pm_version, OLD.pm_version_id, OLD.planned_parts)
  THEN
    IF NOT applying OR OLD.pm_id IS NULL THEN
      RAISE EXCEPTION 'work_order_pm_origin_fixed';
    END IF;
    IF OLD.status IN ('closed', 'cancelled') THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    IF hum_work_order_started(OLD.id) THEN
      RAISE EXCEPTION 'work_order_started';
    END IF;
  END IF;
  IF NEW.pm_id IS NOT NULL THEN
    IF NEW.work_type <> 'preventive' THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW.pm_version_id IS DISTINCT FROM OLD.pm_version_id)
       AND NOT EXISTS (SELECT 1 FROM pm_version v WHERE v.id = NEW.pm_version_id
                       AND v.pm_id = NEW.pm_id AND v.number = NEW.pm_version) THEN
      RAISE EXCEPTION 'work_order_pm_origin_fixed';
    END IF;
    NEW.pm_cycle_ended := (TG_OP = 'UPDATE' AND OLD.pm_cycle_ended)
      OR NEW.status IN ('complete', 'closed', 'cancelled');
  END IF;
  RETURN NEW;
END;
$$;

-- A meter-only cycle has a due reading and no due date. Cycles stay unique
-- by number: a combined PM's time due date can repeat after a meter-governed
-- completion restarts it.
ALTER TABLE pm_cycle_outcome
  ALTER COLUMN due_on DROP NOT NULL,
  ADD COLUMN due_reading double precision,
  ADD COLUMN ended_reading double precision,
  ADD COLUMN governing text CHECK (governing IN ('time', 'meter')),
  ADD COLUMN time_share double precision,
  ADD COLUMN meter_share double precision,
  ADD COLUMN time_interval_days integer,
  ADD COLUMN meter_interval double precision,
  DROP CONSTRAINT pm_cycle_outcome_pm_id_due_on_key,
  ADD CONSTRAINT pm_cycle_outcome_due CHECK (due_on IS NOT NULL OR due_reading IS NOT NULL);

-- 0079's snapshot. A meter edit makes a version. Time-only PMs keep the
-- snapshot they had, so their latest version still matches and no version
-- appears unasked.
CREATE OR REPLACE FUNCTION hum_pm_snapshot(target uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'asset_id', p.asset_id, 'title', p.title, 'work_type', p.work_type,
    'sub_type_id', p.sub_type_id, 'mode', p.mode, 'interval_days', p.interval_days,
    'start_on', p.start_on, 'lead_days', p.lead_days, 'estimated_hours', p.estimated_hours,
    'default_crew_id', p.default_crew_id, 'urgency', p.urgency,
    'tolerance_share', p.tolerance_share, 'checklist', p.checklist, 'parts', p.parts,
    'instructions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'document_id', d.id, 'title', d.title, 'safety', d.safety,
               'version_id', v.id, 'number', v.number, 'file_name', v.file_name,
               'mime_type', v.mime_type, 'byte_size', v.byte_size,
               'approved_at', v.approved_at, 'approved_by_name', v.approved_by_name)
             ORDER BY lower(d.title), d.created_at, d.id)
      FROM document d
      CROSS JOIN LATERAL (
        SELECT x.* FROM document_version x
        WHERE x.document_id = d.id AND x.verified_at IS NOT NULL
          AND (NOT d.safety OR x.approved_at IS NOT NULL)
        ORDER BY x.number DESC LIMIT 1) v
      WHERE (d.pm_id = p.id OR hum_pm_links_procedure(p.id, d.id))
        AND d.archived_at IS NULL AND d.deleted_at IS NULL), '[]'::jsonb))
    || CASE WHEN p.meter_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
         'meter_id', p.meter_id, 'meter_interval', p.meter_interval,
         'start_reading', p.start_reading, 'meter_lead_percent', p.meter_lead_percent) END
  FROM pm p WHERE p.id = target
$$;

DROP TRIGGER hum_z_pm_version ON pm;
CREATE TRIGGER hum_z_pm_version AFTER INSERT OR UPDATE OF
    asset_id, title, work_type, sub_type_id, mode, interval_days, start_on, lead_days,
    estimated_hours, default_crew_id, urgency, tolerance_share, checklist, parts,
    meter_id, meter_interval, start_reading, meter_lead_percent
  ON pm FOR EACH ROW EXECUTE FUNCTION hum_pm_version_of_pm();
