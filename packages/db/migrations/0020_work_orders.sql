-- Work orders (#155, WO rules 1, 5, 10, 12, 18, 19, 21 and 24). A work order
-- sits on an asset or on a location with no asset, carries one of the six
-- work types and an optional company sub-type, and moves through its
-- statuses one step at a time. Every status change keeps its own date,
-- author and reason in work_order_event. Closed and Cancelled are locked:
-- nothing changes on them except reopening a Closed one.

-- A company's sub-types, each beneath one work type (WO rule 5).
CREATE TABLE work_sub_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  work_type text NOT NULL CHECK (work_type IN ('breakdown', 'corrective',
    'preventive', 'inspection', 'safety', 'improvement')),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 80
  ),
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
CREATE UNIQUE INDEX work_sub_type_name_idx
  ON work_sub_type (organisation_id, work_type, lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX work_sub_type_organisation_sync_idx ON work_sub_type (organisation_id, sync_seq);
SELECT hum_attach_record_table('work_sub_type');

CREATE TABLE work_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- Given by Hum when the work order reaches it; whatever a writer sends is replaced.
  code text NOT NULL DEFAULT '',
  asset_id uuid REFERENCES asset (id),
  -- The asset's location, or the location chosen for work with no asset.
  location_id uuid NOT NULL REFERENCES location (id),
  title text NOT NULL CHECK (
    title = btrim(title,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(title) BETWEEN 1 AND 200
  ),
  work_type text NOT NULL CHECK (work_type IN ('breakdown', 'corrective',
    'preventive', 'inspection', 'safety', 'improvement')),
  sub_type_id uuid REFERENCES work_sub_type (id),
  description text CHECK (
    description = btrim(description,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(description) BETWEEN 1 AND 4000
  ),
  estimated_hours numeric(6, 2) CHECK (estimated_hours > 0 AND estimated_hours <= 9999),
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('requested',
    'approved', 'planned', 'scheduled', 'in_progress', 'on_hold', 'complete',
    'closed', 'cancelled')),
  -- When it entered its status, by Hum's clock. Stamped by the rules trigger.
  status_since timestamptz NOT NULL DEFAULT now(),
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
CREATE UNIQUE INDEX work_order_code_idx ON work_order (site_id, code);
CREATE INDEX work_order_site_sync_idx ON work_order (site_id, sync_seq);
CREATE INDEX work_order_asset_idx ON work_order (asset_id);
CREATE INDEX work_order_location_idx ON work_order (location_id);

-- The moves a status may make (WO rules 1, 12 and 24): forward one step,
-- back one step, cancel before Complete, close a Complete one, reopen a
-- Closed one. `packages/session/src/work-order-lifecycle.ts` holds the same
-- table with who may make each move; this one guards every writer.
CREATE FUNCTION hum_work_order_move_allowed(from_status text, to_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (from_status, to_status) IN (
    ('approved', 'planned'), ('planned', 'scheduled'), ('scheduled', 'in_progress'),
    ('in_progress', 'complete'), ('complete', 'closed'),
    ('planned', 'approved'), ('scheduled', 'planned'), ('in_progress', 'scheduled'),
    ('complete', 'in_progress'),
    ('closed', 'in_progress'))
    OR (to_status = 'cancelled' AND from_status IN ('requested', 'approved',
        'planned', 'scheduled', 'in_progress', 'on_hold'))
$$;

CREATE FUNCTION hum_work_order_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  place location%ROWTYPE;
  thing asset%ROWTYPE;
  sub work_sub_type%ROWTYPE;
  n numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A new work order starts at Approved (WO rule 24). Requests (#147) and
    -- on-the-spot work (WO rule 4) bring the other starting points.
    IF NEW.status <> 'approved' THEN
      RAISE EXCEPTION 'work_order_start_status';
    END IF;
    NEW.status_since := clock_timestamp();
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
       OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'work_order_kept';
    END IF;
    IF (NEW.asset_id, NEW.location_id) IS DISTINCT FROM (OLD.asset_id, OLD.location_id) THEN
      RAISE EXCEPTION 'work_order_place_fixed';
    END IF;
    IF OLD.status IN ('closed', 'cancelled')
       AND ((NEW.title, NEW.work_type, NEW.sub_type_id, NEW.description, NEW.estimated_hours)
            IS DISTINCT FROM
            (OLD.title, OLD.work_type, OLD.sub_type_id, OLD.description, OLD.estimated_hours)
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

CREATE TRIGGER hum_a_work_order_rules BEFORE INSERT OR UPDATE ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_rules();

SELECT hum_attach_record_table('work_order');

-- Each status a work order entered, kept for good: the stepper's dates, the
-- dated history and the status entries in Activity read it. Written by the
-- trigger below, so every writer (the API, sync, a review decision) leaves
-- one. The reason comes from `hum.reason`, which the writer sets for the
-- moves that need one.
CREATE TABLE work_order_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  kind text NOT NULL CHECK (kind IN ('created', 'moved', 'moved_back',
    'cancelled', 'closed', 'reopened')),
  from_status text CHECK (from_status IN ('requested', 'approved', 'planned',
    'scheduled', 'in_progress', 'on_hold', 'complete', 'closed', 'cancelled')),
  to_status text NOT NULL CHECK (to_status IN ('requested', 'approved',
    'planned', 'scheduled', 'in_progress', 'on_hold', 'complete', 'closed',
    'cancelled')),
  CHECK ((from_status IS NULL) = (kind = 'created')),
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  CHECK ((reason IS NOT NULL) = (kind IN ('moved_back', 'cancelled', 'reopened'))),
  -- The role the person acted in, whether it was their company role, and
  -- their name then, so a phone shows who without a people list.
  role text,
  company_role boolean,
  CHECK ((role IS NULL) = (company_role IS NULL)),
  actor_name text NOT NULL,
  -- When the person's device made the move (null when made on the web), and
  -- whether it was made with no signal. created_at is when Hum received it.
  made_at timestamptz,
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX work_order_event_site_sync_idx ON work_order_event (site_id, sync_seq);
CREATE INDEX work_order_event_work_order_idx ON work_order_event (work_order_id, created_at);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON work_order_event
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON work_order_event
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON work_order_event
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

CREATE FUNCTION hum_work_order_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  role text := nullif(current_setting('hum.actor_role', true), '');
  made text := nullif(current_setting('hum.made_at', true), '');
  given text := nullif(current_setting('hum.reason', true), '');
  move text;
BEGIN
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
    to_status, reason, role, company_role, actor_name, made_at, made_offline)
  VALUES (NEW.site_id, NEW.id, move,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
    CASE WHEN move IN ('moved_back', 'cancelled', 'reopened') THEN given END,
    role, CASE WHEN role IS NULL THEN NULL
               ELSE current_setting('hum.actor_company_role', true) = 'true' END,
    hum_actor_name(actor), made::timestamptz,
    coalesce(nullif(current_setting('hum.made_offline', true), '')::boolean, false));
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_work_order_event AFTER INSERT OR UPDATE OF status ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_event();

-- A late entry on a work order arrives after it was Closed or Cancelled
-- (WO rule 18), beside a Retired asset and ended access.
ALTER TABLE sync_conflict DROP CONSTRAINT sync_conflict_late_reason_check;
ALTER TABLE sync_conflict ADD CONSTRAINT sync_conflict_late_reason_check
  CHECK (late_reason IN ('retired', 'access_ended', 'closed', 'cancelled'));
