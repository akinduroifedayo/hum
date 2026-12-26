-- Work orders from an import (#1489; Import rules 1, 6, 14 and 17). This row is
-- what marks one imported: its old number, and what the old system said of the
-- work, kept as history. It moves no stock, logs no time and posts no cost.
-- It is written before its work order, in one transaction, and is the only
-- way a work order starts Planned or Closed.
CREATE TABLE work_order_import (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL,
  work_order_id uuid NOT NULL UNIQUE,
  batch_id uuid NOT NULL,
  -- The old system's number; null when the file has no identifying column.
  source_id text CHECK (source_id = btrim(source_id)
                        AND char_length(source_id) BETWEEN 1 AND 200),
  status text NOT NULL CHECK (status IN ('approved', 'planned', 'closed')),
  -- The file's own days. One it lacks stays null.
  created_on date,
  due date,
  started_on date,
  completed_on date,
  closed_on date,
  -- The rows it came from: {source, row}.
  origins jsonb NOT NULL
    CHECK (jsonb_typeof(origins) = 'array' AND origins <> '[]'::jsonb),
  -- Who each row names: {origin, field, name, person_id}.
  people jsonb NOT NULL CHECK (jsonb_typeof(people) = 'array'),
  -- {problem, cause, remedy, time_taken, parts_used, origins}, as written.
  history jsonb NOT NULL CHECK (jsonb_typeof(history) = 'array'),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id),
  FOREIGN KEY (site_id, work_order_id) REFERENCES work_order (site_id, id)
    DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX work_order_import_batch_idx ON work_order_import (batch_id);
CREATE INDEX work_order_import_source_idx ON work_order_import (site_id, source_id)
  WHERE source_id IS NOT NULL;

-- Whether this transaction is that batch being imported at that site by an
-- Admin there. The settings only have to agree, so the audit trail names the
-- batch and nothing raises an event; the batch, the person and their role are
-- read from their records. A stamp renews sync_txid on every update, so only
-- a batch still at version 1 was made in this transaction.
CREATE FUNCTION hum_import_writer(batch uuid, site uuid) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  actor text := hum_current_actor();
  named jsonb := nullif(current_setting('hum.source_named', true), '')::jsonb;
BEGIN
  IF actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;
  RETURN current_setting('hum.source', true) IS NOT DISTINCT FROM 'import'
    AND (named ->> 'kind', named ->> 'id', named ->> 'by_id')
        IS NOT DISTINCT FROM ('import', batch::text, actor)
    AND NOT hum_is_agent(actor)
    AND EXISTS (
      SELECT 1 FROM import_batch b
      JOIN site s ON s.id = b.site_id
      JOIN person p ON p.id = actor::uuid AND p.organisation_id = s.organisation_id
      WHERE b.id = batch AND b.site_id = site AND b.created_by = actor
        AND b.version = 1 AND b.sync_txid = pg_current_xact_id()
        AND b.deleted_at IS NULL AND s.deleted_at IS NULL
        AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
        AND (p.company_role = 'Admin' OR EXISTS (
          SELECT 1 FROM site_member m
          WHERE m.site_id = s.id AND m.person_id = actor
            AND m.deleted_at IS NULL AND 'Admin' = ANY (m.roles))));
END;
$$;

CREATE FUNCTION hum_work_order_import_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT hum_import_writer(NEW.batch_id, NEW.site_id) THEN
    RAISE EXCEPTION 'work_order_import_refused';
  END IF;
  NEW.sync_txid := pg_current_xact_id();
  -- The importer's own lock: one import at a time at a site.
  PERFORM pg_advisory_xact_lock(hashtextextended('import:' || NEW.site_id::text, 0));
  -- Work already in Hum is never marked imported afterwards.
  IF EXISTS (SELECT 1 FROM work_order w WHERE w.id = NEW.work_order_id) THEN
    RAISE EXCEPTION 'work_order_import_refused';
  END IF;
  -- A row whose work order isn't written yet counts too.
  IF EXISTS (
    SELECT 1 FROM work_order_import i LEFT JOIN work_order w ON w.id = i.work_order_id
    WHERE i.site_id = NEW.site_id AND i.source_id = NEW.source_id
      AND w.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'work_order_import_duplicate';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(NEW.people) AS x (field text, name text, person_id uuid, origin jsonb)
    WHERE coalesce(x.field NOT IN ('assigned_to', 'completed_by', 'primary_user', 'contractors')
                   OR btrim(x.name) = '' OR jsonb_typeof(x.origin) <> 'object', true)
       OR (x.person_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM person p JOIN site s ON s.organisation_id = p.organisation_id
         WHERE p.id = x.person_id AND s.id = NEW.site_id AND p.deleted_at IS NULL))) THEN
    RAISE EXCEPTION 'work_order_import_person_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_work_order_import_rules BEFORE INSERT ON work_order_import
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_import_rules();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON work_order_import
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON work_order_import
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON work_order_import
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

-- 0123_backlog_labour.sql's, with only the start of imported work added.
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
