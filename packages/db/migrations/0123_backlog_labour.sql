ALTER TABLE work_order
  ADD COLUMN planned_headcount integer
    CONSTRAINT work_order_planned_headcount_valid
    CHECK (planned_headcount BETWEEN 1 AND 999),
  ADD COLUMN labour_hours_override numeric
    CONSTRAINT work_order_labour_hours_override_valid
    CHECK (labour_hours_override > 0 AND labour_hours_override <= 9999
      AND labour_hours_override = round(labour_hours_override, 2));

CREATE OR REPLACE FUNCTION hum_work_order_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  place location%ROWTYPE;
  thing asset%ROWTYPE;
  sub work_sub_type%ROWTYPE;
  n numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.unplanned THEN
      IF NEW.work_type NOT IN ('breakdown', 'safety') OR NEW.asset_id IS NULL
         OR NEW.status <> 'in_progress' OR NEW.lead_id::text IS DISTINCT FROM hum_current_actor()
         OR NEW.follow_up_of IS NOT NULL THEN
        RAISE EXCEPTION 'work_order_start_status';
      END IF;
    ELSIF NEW.status <> 'approved' THEN
      RAISE EXCEPTION 'work_order_start_status';
    END IF;
    NEW.status_since := CASE WHEN NEW.unplanned THEN least(NEW.target_from, clock_timestamp()) ELSE clock_timestamp() END;
    NEW.priority_overridden := false;
    IF NEW.asset_id IS NOT NULL THEN
      SELECT * INTO thing FROM asset WHERE id = NEW.asset_id FOR SHARE;
      IF NOT FOUND OR thing.deleted_at IS NOT NULL OR thing.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'work_order_asset_missing';
      END IF;
      IF thing.state = 'retired' THEN
        RAISE EXCEPTION 'work_order_asset_retired';
      END IF;
      NEW.location_id := thing.location_id;
    END IF;
    SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
    IF NOT FOUND OR place.deleted_at IS NOT NULL OR place.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'work_order_location_missing';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.site_id::text || ':work_order', 0));
    SELECT coalesce(max(substring(w.code FROM '^WO-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM work_order w WHERE w.site_id = NEW.site_id;
    NEW.code := 'WO-' || lpad(n::text, greatest(4, length(n::text)), '0');
  ELSE
    IF NEW.unplanned IS DISTINCT FROM OLD.unplanned OR NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.code IS DISTINCT FROM OLD.code
       OR NEW.deleted_at IS NOT NULL
       OR (NEW.urgency, NEW.target_from) IS DISTINCT FROM (OLD.urgency, OLD.target_from) THEN
      RAISE EXCEPTION 'work_order_kept';
    END IF;
    IF (NEW.asset_id, NEW.location_id) IS DISTINCT FROM (OLD.asset_id, OLD.location_id) THEN
      RAISE EXCEPTION 'work_order_place_fixed';
    END IF;
    IF OLD.status IN ('closed', 'cancelled')
       AND ((NEW.title, NEW.work_type, NEW.sub_type_id, NEW.description, NEW.estimated_hours,
             NEW.planned_headcount, NEW.labour_hours_override, NEW.priority, NEW.finish_by)
            IS DISTINCT FROM
            (OLD.title, OLD.work_type, OLD.sub_type_id, OLD.description, OLD.estimated_hours,
             OLD.planned_headcount, OLD.labour_hours_override, OLD.priority, OLD.finish_by)
            OR (NEW.status IS DISTINCT FROM OLD.status
                AND NOT (OLD.status = 'closed' AND NEW.status = 'in_progress'))) THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT hum_work_order_move_allowed(OLD.status, NEW.status) THEN
        RAISE EXCEPTION 'work_order_move_invalid';
      END IF;
      NEW.status_since := clock_timestamp();
    ELSE
      NEW.status_since := OLD.status_since;
    END IF;
    NEW.priority_overridden := OLD.priority_overridden
      OR NEW.priority IS DISTINCT FROM OLD.priority;
  END IF;

  IF NEW.sub_type_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR (NEW.sub_type_id, NEW.work_type)
          IS DISTINCT FROM (OLD.sub_type_id, OLD.work_type)) THEN
    SELECT * INTO sub FROM work_sub_type WHERE id = NEW.sub_type_id;
    IF NOT FOUND OR sub.deleted_at IS NOT NULL OR sub.work_type <> NEW.work_type
       OR sub.organisation_id <> (SELECT s.organisation_id FROM site s WHERE s.id = NEW.site_id) THEN
      RAISE EXCEPTION 'work_order_sub_type_invalid';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
