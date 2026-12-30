-- A later import brings back a Cancelled order that an undo kept (#1489; Import
-- rules 3, 15 and 16): the same order, exactly as Hum has it. Its row in
-- `import_batch_refresh` says when it was hidden, so undoing that import hides
-- it again. Nothing else of an order changes either way.

-- Adds the kind to 0217's check. One that another import added first stays.
DO $$
DECLARE
  found text;
  kinds text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO found FROM pg_constraint
  WHERE conrelid = 'import_batch_refresh'::regclass
    AND conname = 'import_batch_refresh_kind_check';
  kinds := substring(found FROM
    '^CHECK \(\(kind = ANY \(ARRAY\[((?:''[a-z_]+''::text(?:, )?)+)\]\)\)\)$');
  IF kinds IS NULL THEN
    RAISE EXCEPTION 'import_batch_refresh_kind_check is not one this upgrade knows: %',
      coalesce(found, 'missing');
  END IF;
  EXECUTE format(
    'ALTER TABLE import_batch_refresh DROP CONSTRAINT import_batch_refresh_kind_check,
       ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind IN (%s, ''work_order''))',
    replace(kinds, '::text', ''));
END;
$$;

-- A phone's edits that still wait for a person, on orders an undo would hide
-- again. `hum_work_order_undo_plan` asks the same of a batch's own orders.
CREATE FUNCTION hum_work_order_waiting_edits(orders uuid[])
RETURNS TABLE (work_order_id uuid, conflict_id uuid)
LANGUAGE sql STABLE AS $$
  SELECT o.id, c.id
  FROM sync_conflict c LEFT JOIN sync_change ch ON ch.change_id = c.change_id
  JOIN work_order o ON o.id = c.record_id
    OR o.id::text = lower(ch.payload -> 'fields' ->> 'work_order_id')
  WHERE (c.status = 'open' OR (c.route = 'review_queue' AND c.undo_until IS NOT NULL))
    AND c.deleted_at IS NULL AND o.id = ANY (orders)
$$;

-- Whether this write only shows a kept order again for the import that is
-- bringing it back, or only hides it again for the undo of that import. The
-- time it carries is always that of the undo that first hid it.
CREATE FUNCTION hum_work_order_brought_back(was work_order, now work_order) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  hidden timestamptz := coalesce(was.undone_at, now.undone_at);
  base bigint := (SELECT base_seq FROM sync_epoch);
  back import_batch_refresh%ROWTYPE;
BEGIN
  IF was.status <> 'cancelled' OR num_nonnulls(was.undone_at, now.undone_at) <> 1
     OR num_nonnulls(was.deleted_at, now.deleted_at) > 0
     OR to_jsonb(now) - 'undone_at'::text - hum_system_columns()
        <> to_jsonb(was) - 'undone_at'::text - hum_system_columns()
     OR NOT EXISTS (
       SELECT 1 FROM work_order_import i
       JOIN work_order_import_undo u ON u.batch_id = i.batch_id
       WHERE i.work_order_id = was.id AND i.site_id = was.site_id AND u.created_at = hidden) THEN
    RETURN false;
  END IF;
  SELECT * INTO back FROM import_batch_refresh r
  WHERE r.record_id = was.id AND r.kind = 'work_order' AND r.site_id = was.site_id
    AND r.undone_at = hidden AND r.before = '{}'::jsonb AND r.sync_seq > base
  ORDER BY r.sync_seq DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF now.undone_at IS NULL THEN
    -- What it is on has to be in use again first.
    RETURN back.sync_txid = pg_current_xact_id()
      AND hum_import_writer(back.batch_id, was.site_id)
      AND EXISTS (SELECT 1 FROM location l
        WHERE l.id = was.location_id AND l.deleted_at IS NULL AND l.undone_at IS NULL)
      AND (was.asset_id IS NULL OR EXISTS (SELECT 1 FROM asset a
        WHERE a.id = was.asset_id AND a.deleted_at IS NULL AND a.undone_at IS NULL));
  END IF;
  -- Hiding it again is part of undoing that batch, the newest at the site.
  RETURN hum_import_undoer(back.batch_id, was.site_id)
    AND EXISTS (
      SELECT 1 FROM import_batch b
      WHERE b.id = back.batch_id AND b.undone_at IS NOT NULL
        AND b.sync_txid = pg_current_xact_id() AND b.sync_seq > base
        AND NOT EXISTS (
          SELECT 1 FROM import_batch later
          WHERE later.site_id = b.site_id AND later.number > b.number
            AND later.undone_at IS NULL AND later.deleted_at IS NULL))
    AND NOT EXISTS (SELECT 1 FROM hum_work_order_waiting_edits(ARRAY[was.id]));
END;
$$;

-- 0227's, with only an import's own bring-back, and the undo of that, added.
CREATE OR REPLACE FUNCTION hum_work_order_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  place location%ROWTYPE;
  thing asset%ROWTYPE;
  sub work_sub_type%ROWTYPE;
  n numeric;
  imported work_order_import%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.undone_at IS NOT NULL THEN
      RAISE EXCEPTION 'work_order_kept';
    END IF;
    -- Its deferred key means the row can only be from this transaction.
    SELECT * INTO imported FROM work_order_import i WHERE i.work_order_id = NEW.id;
    IF FOUND THEN
      IF NEW.status <> imported.status
         OR NOT hum_import_writer(imported.batch_id, NEW.site_id)
         OR NEW.unplanned OR NEW.deleted_at IS NOT NULL
         OR num_nonnulls(NEW.follow_up_of, NEW.pm_id, NEW.lead_id, NEW.crew_id,
              NEW.scheduled_day, NEW.estimated_cost, NEW.parts_kitted_stock_met,
              NEW.parts_kit_ready_at, NEW.purchase_services_booked) > 0
         OR NEW.planned_parts <> '[]'::jsonb
         OR (NEW.status = 'closed' AND NEW.assignee_ids <> '[]'::jsonb) THEN
        RAISE EXCEPTION 'work_order_import_refused';
      END IF;
    ELSIF NEW.unplanned THEN
      IF NEW.work_type NOT IN ('breakdown', 'safety') OR NEW.asset_id IS NULL
         OR NEW.status <> 'in_progress' OR NEW.lead_id::text IS DISTINCT FROM hum_current_actor()
         OR NEW.follow_up_of IS NOT NULL THEN
        RAISE EXCEPTION 'work_order_start_status';
      END IF;
    ELSIF NEW.status <> 'approved' THEN
      RAISE EXCEPTION 'work_order_start_status';
    END IF;
    NEW.status_since := CASE WHEN NEW.unplanned THEN least(NEW.target_from, clock_timestamp()) ELSE clock_timestamp() END;
    IF imported.status = 'closed' THEN
      -- The day the old system gives; without one, only when Hum got it.
      NEW.status_since := least(NEW.status_since, (
        SELECT coalesce(imported.closed_on, imported.completed_on)::timestamp AT TIME ZONE s.time_zone
        FROM site s WHERE s.id = NEW.site_id));
    END IF;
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
    IF num_nonnulls(OLD.undone_at, NEW.undone_at, OLD.deleted_at, NEW.deleted_at) > 0 THEN
      IF hum_work_order_brought_back(OLD, NEW) THEN
        NEW.status_since := OLD.status_since;
        RETURN NEW;
      END IF;
      -- Only the undo of its own import marks one, once, and changes nothing else.
      IF OLD.undone_at IS NOT NULL OR OLD.deleted_at IS NOT NULL
         OR NEW.deleted_at IS DISTINCT FROM
            (CASE WHEN OLD.status <> 'cancelled' THEN NEW.undone_at END)
         OR to_jsonb(NEW) - ARRAY['undone_at', 'deleted_at'] - hum_system_columns()
            <> to_jsonb(OLD) - ARRAY['undone_at', 'deleted_at'] - hum_system_columns()
         OR NOT EXISTS (
           SELECT 1 FROM work_order_import i
           JOIN work_order_import_undo u ON u.batch_id = i.batch_id
           WHERE i.work_order_id = OLD.id AND u.created_at = NEW.undone_at
             AND u.sync_txid = pg_current_xact_id()
             AND u.sync_seq > (SELECT base_seq FROM sync_epoch)) THEN
        RAISE EXCEPTION 'work_order_kept';
      END IF;
      NEW.status_since := OLD.status_since;
      RETURN NEW;
    END IF;
    IF NEW.unplanned IS DISTINCT FROM OLD.unplanned OR NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.code IS DISTINCT FROM OLD.code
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
