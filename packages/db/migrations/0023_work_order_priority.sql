-- Priority from criticality and urgency, with a planner's override (#156,
-- WO rule 6). Hum works a work order's priority and target finish out once,
-- when it is made, from the site's table and targets then; a later change to
-- either, or to the asset's criticality, never moves it. The server is the
-- authority for the numbers; these checks keep their shape.

CREATE FUNCTION hum_priority_table_ok(t jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  urgency text;
  level text;
BEGIN
  IF jsonb_typeof(t) IS DISTINCT FROM 'object'
     OR (SELECT count(*) FROM jsonb_object_keys(t)) <> 4 THEN
    RETURN false;
  END IF;
  FOREACH urgency IN ARRAY ARRAY['emergency', 'high', 'normal', 'low'] LOOP
    IF jsonb_typeof(t -> urgency) IS DISTINCT FROM 'object'
       OR (SELECT count(*) FROM jsonb_object_keys(t -> urgency)) <> 4 THEN
      RETURN false;
    END IF;
    FOREACH level IN ARRAY ARRAY['A', 'B', 'C', 'D'] LOOP
      IF (t -> urgency -> level) IS NULL
         OR (t -> urgency -> level) NOT IN ('1'::jsonb, '2', '3', '4') THEN
        RETURN false;
      END IF;
    END LOOP;
  END LOOP;
  RETURN true;
END;
$$;

-- Minutes to the target finish for priorities 1 to 4: whole hours, up to 365 days.
CREATE FUNCTION hum_priority_targets_ok(t jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  p text;
  minutes numeric;
BEGIN
  IF jsonb_typeof(t) IS DISTINCT FROM 'object'
     OR (SELECT count(*) FROM jsonb_object_keys(t)) <> 4 THEN
    RETURN false;
  END IF;
  FOREACH p IN ARRAY ARRAY['1', '2', '3', '4'] LOOP
    IF jsonb_typeof(t -> p) IS DISTINCT FROM 'number' THEN
      RETURN false;
    END IF;
    minutes := (t ->> p)::numeric;
    IF minutes <> trunc(minutes) OR minutes <= 0 OR minutes % 60 <> 0
       OR minutes > 365 * 24 * 60 THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

-- A site with no row uses WO rule 6's table and targets.
CREATE TABLE site_priority_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  priority_table jsonb NOT NULL CHECK (hum_priority_table_ok(priority_table)),
  targets jsonb NOT NULL CHECK (hum_priority_targets_ok(targets)),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX site_priority_setting_once ON site_priority_setting (site_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_priority_setting_site_sync_idx ON site_priority_setting (site_id, sync_seq);
SELECT hum_attach_record_table('site_priority_setting');

ALTER TABLE work_order
  ADD COLUMN urgency text CHECK (urgency IN ('emergency', 'high', 'normal', 'low')),
  ADD COLUMN priority smallint CHECK (priority BETWEEN 1 AND 4),
  ADD COLUMN priority_overridden boolean NOT NULL DEFAULT false,
  ADD COLUMN target_from timestamptz,
  ADD COLUMN finish_by timestamptz;

-- Work orders made before this get Normal urgency, and the priority the
-- default table gives their asset's criticality now (C with none).
SELECT set_config('hum.actor', 'system:migration', true);
SELECT set_config('hum.source', 'hum', true);
WITH given AS (
  SELECT w.id,
    least(w.created_at, coalesce(
      (SELECT e.made_at FROM work_order_event e
       WHERE e.work_order_id = w.id AND e.kind = 'created' LIMIT 1),
      w.created_at)) AS start,
    CASE WHEN a.criticality IS NULL THEN 3
         ELSE CASE greatest((a.criticality ->> 'safety')::int,
                            (a.criticality ->> 'production')::int,
                            (a.criticality ->> 'quality')::int,
                            (a.criticality ->> 'repairCost')::int)
              WHEN 5 THEN 2 WHEN 4 THEN 3 WHEN 3 THEN 3 ELSE 4 END
    END AS priority
  FROM work_order w LEFT JOIN asset a ON a.id = w.asset_id
)
UPDATE work_order w
SET urgency = 'normal', priority = given.priority, target_from = given.start,
    finish_by = given.start + CASE given.priority
      WHEN 2 THEN interval '24 hours' WHEN 3 THEN interval '7 days'
      ELSE interval '30 days' END
FROM given WHERE given.id = w.id;

ALTER TABLE work_order
  ALTER COLUMN urgency SET NOT NULL,
  ALTER COLUMN priority SET NOT NULL,
  ALTER COLUMN target_from SET NOT NULL,
  ALTER COLUMN finish_by SET NOT NULL;

CREATE OR REPLACE FUNCTION hum_work_order_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  place location%ROWTYPE;
  thing asset%ROWTYPE;
  sub work_sub_type%ROWTYPE;
  n numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'approved' THEN
      RAISE EXCEPTION 'work_order_start_status';
    END IF;
    NEW.status_since := clock_timestamp();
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
    IF NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.code IS DISTINCT FROM OLD.code
       OR NEW.deleted_at IS NOT NULL
       OR (NEW.urgency, NEW.target_from) IS DISTINCT FROM (OLD.urgency, OLD.target_from) THEN
      RAISE EXCEPTION 'work_order_kept';
    END IF;
    IF (NEW.asset_id, NEW.location_id) IS DISTINCT FROM (OLD.asset_id, OLD.location_id) THEN
      RAISE EXCEPTION 'work_order_place_fixed';
    END IF;
    IF OLD.status IN ('closed', 'cancelled')
       AND ((NEW.title, NEW.work_type, NEW.sub_type_id, NEW.description, NEW.estimated_hours,
             NEW.priority, NEW.finish_by)
            IS DISTINCT FROM
            (OLD.title, OLD.work_type, OLD.sub_type_id, OLD.description, OLD.estimated_hours,
             OLD.priority, OLD.finish_by)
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

-- A priority change is its own event, with no status; `created` keeps the
-- priority Hum gave.
ALTER TABLE work_order_event
  ADD COLUMN from_priority smallint CHECK (from_priority BETWEEN 1 AND 4),
  ADD COLUMN to_priority smallint CHECK (to_priority BETWEEN 1 AND 4),
  ALTER COLUMN to_status DROP NOT NULL,
  DROP CONSTRAINT work_order_event_kind_check,
  ADD CONSTRAINT work_order_event_kind_check CHECK (kind IN ('created', 'moved',
    'moved_back', 'cancelled', 'closed', 'reopened', 'priority_changed')),
  DROP CONSTRAINT work_order_event_check,
  ADD CONSTRAINT work_order_event_status_shape CHECK (CASE kind
    WHEN 'created' THEN from_status IS NULL AND to_status IS NOT NULL
    WHEN 'priority_changed' THEN from_status IS NULL AND to_status IS NULL
    ELSE from_status IS NOT NULL AND to_status IS NOT NULL END),
  ADD CONSTRAINT work_order_event_priority_shape CHECK (CASE kind
    WHEN 'created' THEN from_priority IS NULL
    WHEN 'priority_changed' THEN from_priority IS NOT NULL AND to_priority IS NOT NULL
      AND from_priority <> to_priority
    ELSE from_priority IS NULL AND to_priority IS NULL END),
  DROP CONSTRAINT work_order_event_check1,
  ADD CONSTRAINT work_order_event_reason_needed CHECK ((reason IS NOT NULL) =
    (kind IN ('moved_back', 'cancelled', 'reopened', 'priority_changed')));

CREATE OR REPLACE FUNCTION hum_work_order_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  role text := nullif(current_setting('hum.actor_role', true), '');
  made text := nullif(current_setting('hum.made_at', true), '');
  given text := nullif(current_setting('hum.reason', true), '');
  company boolean := CASE WHEN role IS NULL THEN NULL
                          ELSE current_setting('hum.actor_company_role', true) = 'true' END;
  offline boolean := coalesce(nullif(current_setting('hum.made_offline', true), '')::boolean, false);
  move text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.priority IS DISTINCT FROM OLD.priority THEN
    IF given IS NULL THEN
      RAISE EXCEPTION 'work_order_reason_required';
    END IF;
    INSERT INTO work_order_event (site_id, work_order_id, kind, from_priority,
      to_priority, reason, role, company_role, actor_name, made_at, made_offline)
    VALUES (NEW.site_id, NEW.id, 'priority_changed', OLD.priority, NEW.priority,
      given, role, company, hum_actor_name(actor), made::timestamptz, offline);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;
  move := CASE
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN NEW.status = 'cancelled' THEN 'cancelled'
    WHEN NEW.status = 'closed' THEN 'closed'
    WHEN OLD.status = 'closed' THEN 'reopened'
    WHEN (OLD.status, NEW.status) IN (('planned', 'approved'), ('scheduled', 'planned'),
         ('in_progress', 'scheduled'), ('complete', 'in_progress')) THEN 'moved_back'
    ELSE 'moved' END;
  IF move IN ('moved_back', 'cancelled', 'reopened') AND given IS NULL THEN
    RAISE EXCEPTION 'work_order_reason_required';
  END IF;
  INSERT INTO work_order_event (site_id, work_order_id, kind, from_status,
    to_status, to_priority, reason, role, company_role, actor_name, made_at, made_offline)
  VALUES (NEW.site_id, NEW.id, move,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
    CASE WHEN TG_OP = 'INSERT' THEN NEW.priority END,
    CASE WHEN move IN ('moved_back', 'cancelled', 'reopened') THEN given END,
    role, company, hum_actor_name(actor), made::timestamptz, offline);
  RETURN NULL;
END;
$$;

DROP TRIGGER hum_work_order_event ON work_order;
CREATE TRIGGER hum_work_order_event AFTER INSERT OR UPDATE OF status, priority ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_event();
