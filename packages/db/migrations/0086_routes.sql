-- Routes (#522; PM rule 1, WO rule 18, DESIGN.md "Routes"). A route is a
-- `pm` row of kind `route` on a location, carrying its stops as ordered
-- JSON the way an asset PM carries its checklist and parts, so versions,
-- the saved snapshot and `apply` work as they do for asset PMs. Its work
-- order is on the location, with one `work_order_checkpoint` per stop and a
-- `checkpoint_result` per done or skipped stop (the first to reach Hum counts).

-- A stop: its asset, the steps done there and the meters read there.
CREATE FUNCTION hum_pm_checkpoints_ok(checkpoints jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  reading jsonb;
  uuid_shape text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  assets text[] := '{}';
  meters text[];
BEGIN
  IF jsonb_typeof(checkpoints) IS DISTINCT FROM 'array'
     OR jsonb_array_length(checkpoints) NOT BETWEEN 1 AND 200 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(checkpoints) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
          IS DISTINCT FROM ARRAY['asset_id', 'checklist', 'readings']
       OR jsonb_typeof(item -> 'asset_id') IS DISTINCT FROM 'string'
       OR item ->> 'asset_id' !~ uuid_shape
       OR item ->> 'asset_id' = ANY (assets)
       OR NOT (item -> 'checklist' = '[]'::jsonb
               OR hum_checklist_template_steps_ok(item -> 'checklist'))
       OR jsonb_typeof(item -> 'readings') IS DISTINCT FROM 'array' THEN
      RETURN false;
    END IF;
    assets := assets || (item ->> 'asset_id');
    meters := '{}';
    FOR reading IN SELECT * FROM jsonb_array_elements(item -> 'readings') LOOP
      IF jsonb_typeof(reading) IS DISTINCT FROM 'object'
         OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(reading) k)
            IS DISTINCT FROM ARRAY['meter_id', 'required']
         OR jsonb_typeof(reading -> 'meter_id') IS DISTINCT FROM 'string'
         OR reading ->> 'meter_id' !~ uuid_shape
         OR reading ->> 'meter_id' = ANY (meters)
         OR jsonb_typeof(reading -> 'required') IS DISTINCT FROM 'boolean' THEN
        RETURN false;
      END IF;
      meters := meters || (reading ->> 'meter_id');
    END LOOP;
  END LOOP;
  RETURN true;
END;
$$;

ALTER TABLE pm
  ADD COLUMN kind text NOT NULL DEFAULT 'asset' CHECK (kind IN ('asset', 'route')),
  ADD COLUMN location_id uuid REFERENCES location (id),
  ADD COLUMN checkpoints jsonb NOT NULL DEFAULT '[]'::jsonb,
  ALTER COLUMN asset_id DROP NOT NULL,
  ADD CONSTRAINT pm_kind_shape CHECK (
    (kind = 'asset' AND asset_id IS NOT NULL AND location_id IS NULL
      AND checkpoints = '[]'::jsonb)
    OR (kind = 'route' AND asset_id IS NULL AND location_id IS NOT NULL
      AND meter_id IS NULL
      AND checklist = '[]'::jsonb AND parts = '[]'::jsonb
      AND hum_pm_checkpoints_ok(checkpoints)));
CREATE INDEX pm_route_checkpoints ON pm USING gin (checkpoints jsonb_path_ops)
  WHERE kind = 'route';

-- A PM's kind never changes; a route's location is a live one at its site.
CREATE FUNCTION hum_pm_route_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.kind IS DISTINCT FROM OLD.kind THEN
    RAISE EXCEPTION 'pm_kind_fixed';
  END IF;
  IF NEW.location_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.location_id IS DISTINCT FROM OLD.location_id)
     AND NOT EXISTS (
       SELECT 1 FROM location l
       WHERE l.id = NEW.location_id AND l.site_id = NEW.site_id AND l.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'pm_location_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_route_rules BEFORE INSERT OR UPDATE ON pm
  FOR EACH ROW EXECUTE FUNCTION hum_pm_route_rules();

-- 0085's snapshot. A route's version also holds its location and stops; an
-- asset PM's snapshot is unchanged, so no asset PM gets a new version.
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
    || CASE WHEN p.kind = 'route' THEN jsonb_build_object(
         'kind', p.kind, 'location_id', p.location_id, 'checkpoints', p.checkpoints)
       ELSE '{}'::jsonb END
  FROM pm p WHERE p.id = target
$$;

DROP TRIGGER hum_z_pm_version ON pm;
CREATE TRIGGER hum_z_pm_version AFTER INSERT OR UPDATE OF
    asset_id, title, work_type, sub_type_id, mode, interval_days, start_on, lead_days,
    estimated_hours, default_crew_id, urgency, tolerance_share, checklist, parts,
    meter_id, meter_interval, start_reading, meter_lead_percent, location_id, checkpoints
  ON pm FOR EACH ROW EXECUTE FUNCTION hum_pm_version_of_pm();

-- A cycle's outcome per stop (`PmCycleRecord.checkpoints`), for routes.
ALTER TABLE pm_cycle_outcome
  ADD COLUMN checkpoints jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(checkpoints) = 'array');

-- A route work order's stops, in walking order. Only the PM code writes
-- them, while the cycle is open: `left_out` while the asset is paused,
-- `dropped` once it is Retired. `readings` are the stop's meters
-- (`{meter_id, required}`), copied from the PM version.
CREATE TABLE work_order_checkpoint (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  position integer NOT NULL CHECK (position > 0),
  asset_id uuid NOT NULL REFERENCES asset (id),
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'left_out', 'dropped')),
  readings jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(readings) = 'array'),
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
CREATE INDEX work_order_checkpoint_site_sync_idx ON work_order_checkpoint (site_id, sync_seq);
CREATE INDEX work_order_checkpoint_work_order_idx ON work_order_checkpoint (work_order_id, position);
CREATE UNIQUE INDEX work_order_checkpoint_asset_once ON work_order_checkpoint (work_order_id, asset_id)
  WHERE deleted_at IS NULL;

CREATE FUNCTION hum_work_order_checkpoint_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.work_order_id, NEW.asset_id)
     IS DISTINCT FROM (OLD.site_id, OLD.work_order_id, OLD.asset_id) THEN
    RAISE EXCEPTION 'work_order_checkpoint_invalid';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id;
  IF NOT FOUND OR w.site_id <> NEW.site_id OR w.asset_id IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM pm p WHERE p.id = w.pm_id AND p.kind = 'route')
     OR NOT EXISTS (SELECT 1 FROM asset a WHERE a.id = NEW.asset_id AND a.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'work_order_checkpoint_invalid';
  END IF;
  IF w.pm_cycle_ended THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_work_order_checkpoint_rules BEFORE INSERT OR UPDATE ON work_order_checkpoint
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_checkpoint_rules();
SELECT hum_attach_record_table('work_order_checkpoint');

-- A step done at a stop names it, on the same work order, and keeps it.
ALTER TABLE checklist_step ADD COLUMN checkpoint_id uuid REFERENCES work_order_checkpoint (id);
CREATE INDEX checklist_step_checkpoint_idx ON checklist_step (checkpoint_id)
  WHERE checkpoint_id IS NOT NULL;

CREATE FUNCTION hum_checklist_step_checkpoint() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.checkpoint_id IS DISTINCT FROM OLD.checkpoint_id THEN
      RAISE EXCEPTION 'checklist_step_invalid';
    END IF;
  ELSIF NEW.checkpoint_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM work_order_checkpoint c
    WHERE c.id = NEW.checkpoint_id AND c.work_order_id = NEW.work_order_id
      AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'checklist_step_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_checklist_step_checkpoint BEFORE INSERT OR UPDATE ON checklist_step
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_step_checkpoint();

-- A stop done or skipped (with the person's reason). Made on the phone, so a
-- replay names the same row; later ones stay visible, the first counts.
CREATE TABLE checkpoint_result (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  checkpoint_id uuid NOT NULL REFERENCES work_order_checkpoint (id),
  status text NOT NULL CHECK (status IN ('done', 'skipped')),
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  CHECK ((status = 'skipped') = (reason IS NOT NULL)),
  -- When the person recorded it, by the device's clock (never later than Hum's).
  recorded_at timestamptz NOT NULL,
  recorded_by_name text NOT NULL DEFAULT '',
  -- Their role on the work then, as the authority read it.
  recorded_by_role text NOT NULL DEFAULT '',
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX checkpoint_result_site_sync_idx ON checkpoint_result (site_id, sync_seq);
CREATE INDEX checkpoint_result_work_order_idx ON checkpoint_result (work_order_id, sync_seq);
CREATE INDEX checkpoint_result_checkpoint_idx ON checkpoint_result (checkpoint_id, sync_seq);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON checkpoint_result
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON checkpoint_result
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON checkpoint_result
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- Every writer of a stop's result: a stop of the same work order, never on
-- Closed or Cancelled work (an accepted late entry on a Closed one is filed
-- after its reopen), stamped from the actor.
CREATE FUNCTION hum_checkpoint_result_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
BEGIN
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id FOR NO KEY UPDATE;
  IF NOT FOUND OR w.site_id <> NEW.site_id OR NOT EXISTS (
    SELECT 1 FROM work_order_checkpoint c
    WHERE c.id = NEW.checkpoint_id AND c.work_order_id = NEW.work_order_id
      AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'checkpoint_result_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  NEW.recorded_at := least(coalesce(NEW.recorded_at, clock_timestamp()), clock_timestamp());
  NEW.recorded_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_checkpoint_result_rules BEFORE INSERT ON checkpoint_result
  FOR EACH ROW EXECUTE FUNCTION hum_checkpoint_result_rules();
CREATE TRIGGER hum_checkpoint_result_audit AFTER INSERT ON checkpoint_result
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();

-- The stop's counted result: the first to reach Hum.
CREATE FUNCTION hum_checkpoint_status(checkpoint uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT r.status FROM checkpoint_result r
  WHERE r.checkpoint_id = checkpoint ORDER BY r.sync_seq LIMIT 1
$$;

-- 0041's rule, for routes: a required step at a stop that is skipped, left
-- out or dropped never holds Complete, Close or sign-off.
CREATE OR REPLACE FUNCTION hum_checklist_blank_required(work_order uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM checklist_step s
    LEFT JOIN work_order_checkpoint c ON c.id = s.checkpoint_id
    WHERE s.work_order_id = work_order AND s.deleted_at IS NULL AND s.required
      AND NOT EXISTS (SELECT 1 FROM checklist_result r WHERE r.step_id = s.id)
      AND (s.checkpoint_id IS NULL
        OR (c.state = 'active' AND c.deleted_at IS NULL
          AND hum_checkpoint_status(c.id) IS DISTINCT FROM 'skipped')))
$$;

-- Complete waits until every stop still on the route is done or skipped
-- (PM rule 1), also on a reopened work order.
CREATE FUNCTION hum_work_order_checkpoints_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'complete' AND EXISTS (
    SELECT 1 FROM work_order_checkpoint c
    WHERE c.work_order_id = NEW.id AND c.deleted_at IS NULL AND c.state = 'active'
      AND NOT EXISTS (SELECT 1 FROM checkpoint_result r WHERE r.checkpoint_id = c.id)) THEN
    RAISE EXCEPTION 'work_order_checkpoints_undecided';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_c_work_order_checkpoints_gate BEFORE UPDATE OF status ON work_order
  FOR EACH ROW WHEN (NEW.status = 'complete' AND OLD.status IS DISTINCT FROM 'complete')
  EXECUTE FUNCTION hum_work_order_checkpoints_gate();

-- 0061's rule: a reading taken on a work order is of its asset's meter, or
-- of a meter on one of its stops.
CREATE OR REPLACE FUNCTION hum_meter_reading_work_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM work_order w JOIN meter m ON m.site_id = w.site_id
    WHERE m.site_id = NEW.site_id AND m.id = NEW.meter_id AND w.id = NEW.work_order_id
      AND w.deleted_at IS NULL
      AND (m.asset_id = w.asset_id OR EXISTS (
        SELECT 1 FROM work_order_checkpoint c
        WHERE c.work_order_id = w.id AND c.asset_id = m.asset_id AND c.deleted_at IS NULL))) THEN
    RAISE EXCEPTION 'meter_work_order_invalid';
  END IF;
  RETURN NEW;
END;
$$;

-- 0035's part line, which may also name the asset it was used on.
CREATE OR REPLACE FUNCTION hum_closeout_parts_ok(parts jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT parts IS NULL OR (
    jsonb_typeof(parts) = 'array'
    AND jsonb_array_length(parts) <= 100
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(parts) p
      WHERE jsonb_typeof(p) IS DISTINCT FROM 'object'
         OR ((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k)
               IS DISTINCT FROM ARRAY['name', 'quantity']
             AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k)
               IS DISTINCT FROM ARRAY['asset_id', 'name', 'quantity'])
         OR (p ? 'asset_id' AND (jsonb_typeof(p -> 'asset_id') IS DISTINCT FROM 'string'
             OR p ->> 'asset_id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
         OR jsonb_typeof(p -> 'name') IS DISTINCT FROM 'string'
         OR NOT hum_closeout_text_ok(p ->> 'name', 200)
         OR jsonb_typeof(p -> 'quantity') IS DISTINCT FROM 'number'
         OR (p ->> 'quantity')::numeric <= 0
         OR (p ->> 'quantity')::numeric > 1000000
         OR (p ->> 'quantity')::numeric <> round((p ->> 'quantity')::numeric, 3)))
$$;

-- A part line's asset is one of that work order's stops.
CREATE FUNCTION hum_closeout_part_assets() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(NEW.parts_used) p
    WHERE p ? 'asset_id' AND NOT EXISTS (
      SELECT 1 FROM work_order_checkpoint c
      WHERE c.work_order_id = NEW.id AND c.deleted_at IS NULL
        AND c.asset_id = (p ->> 'asset_id')::uuid)) THEN
    RAISE EXCEPTION 'work_order_closeout_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_work_order_closeout_part_assets BEFORE INSERT OR UPDATE OF parts_used
  ON work_order_closeout FOR EACH ROW
  WHEN (jsonb_typeof(NEW.parts_used) = 'array')
  EXECUTE FUNCTION hum_closeout_part_assets();

-- 0078's reason keys, with Hum cancelling a route's work order because
-- every asset on it is paused (`hum.pm_cancel` names that cause).
CREATE OR REPLACE FUNCTION hum_event_reason_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.reason_message_key := CASE
    WHEN NEW.kind = 'closed' AND hum_current_actor() = 'system:auto-close'
      THEN 'session.records.automaticClose'
    WHEN NEW.kind = 'cancelled' AND hum_current_actor() = 'system:pm'
         AND current_setting('hum.pm_cancel', true) = 'route_paused'
      THEN 'session.records.routePaused'
    WHEN NEW.kind = 'cancelled' AND hum_current_actor() = 'system:pm'
      THEN 'session.records.assetRetired'
    WHEN NEW.kind = 'reopened' AND current_setting('hum.late_reopen', true) = 'true'
      THEN 'session.review.LATE_ENTRY_REOPEN_REASON'
    END;
  RETURN NEW;
END;
$$;

-- A follow-up raised from a step at a stop is for that stop's asset, which
-- also gives it the asset's location.
CREATE FUNCTION hum_work_order_route_follow_up() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stop_asset uuid;
BEGIN
  SELECT c.asset_id INTO stop_asset
  FROM checklist_step s JOIN work_order_checkpoint c ON c.id = s.checkpoint_id
  WHERE s.id = NEW.follow_up_step_id;
  IF stop_asset IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.asset_id IS NULL THEN
    NEW.asset_id := stop_asset;
  ELSIF NEW.asset_id <> stop_asset THEN
    RAISE EXCEPTION 'work_order_checkpoint_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_a_work_order_route_follow_up BEFORE INSERT ON work_order
  FOR EACH ROW WHEN (NEW.follow_up_step_id IS NOT NULL)
  EXECUTE FUNCTION hum_work_order_route_follow_up();
