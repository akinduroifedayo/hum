-- Undo of imported work orders (#1489; Import rules 2, 16, 17 and 31). One row
-- undoes one batch: the database works out which orders go and which stay,
-- so a caller can name neither, nor undo part of a batch.
--
-- `undone_at` is on every order an undo took out. One that goes also has
-- `deleted_at`, as any removed record. A Cancelled one stays without it, so
-- whatever it links to is still in use, and every list leaves it out.
ALTER TABLE work_order ADD COLUMN undone_at timestamptz;

CREATE TABLE work_order_import_undo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL,
  batch_id uuid NOT NULL UNIQUE,
  -- The orders it removed.
  removed uuid[] NOT NULL,
  -- [{kind, id, reason, source_id}]: each Cancelled order, and what the same
  -- batch made that one links to. A later import of the same file finds the
  -- order by its old number here and brings it back in place (rule 3).
  kept jsonb NOT NULL CHECK (jsonb_typeof(kept) = 'array'),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id)
);

-- 0192's, and the batch must also be newer than the last restore: a restored
-- row can carry this transaction's ID (#1487).
CREATE OR REPLACE FUNCTION hum_import_writer(batch uuid, site uuid) RETURNS boolean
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
        AND b.sync_seq > (SELECT base_seq FROM sync_epoch)
        AND NOT EXISTS (SELECT 1 FROM work_order_import_undo u WHERE u.batch_id = b.id)
        AND b.deleted_at IS NULL AND s.deleted_at IS NULL
        AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
        AND (p.company_role = 'Admin' OR EXISTS (
          SELECT 1 FROM site_member m
          WHERE m.site_id = s.id AND m.person_id = actor
            AND m.deleted_at IS NULL AND 'Admin' = ANY (m.roles))));
END;
$$;

-- Whether an Admin of the site is undoing that batch, under its own name.
CREATE FUNCTION hum_import_undoer(batch uuid, site uuid) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  actor text := hum_current_actor();
  named jsonb := nullif(current_setting('hum.source_named', true), '')::jsonb;
BEGIN
  IF actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;
  RETURN current_setting('hum.source', true) IS NOT DISTINCT FROM 'import'
    AND current_setting('hum.quiet', true) IS NOT DISTINCT FROM 'true'
    AND NOT hum_is_agent(actor)
    AND EXISTS (
      SELECT 1 FROM import_batch b
      JOIN site s ON s.id = b.site_id
      JOIN person p ON p.id = actor::uuid AND p.organisation_id = s.organisation_id
      WHERE b.id = batch AND b.site_id = site
        AND (named ->> 'kind', named ->> 'id', named ->> 'name', named ->> 'by_id')
            IS NOT DISTINCT FROM ('import', b.id::text, b.file_name, actor)
        AND b.deleted_at IS NULL AND s.deleted_at IS NULL
        AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
        AND (p.company_role = 'Admin' OR EXISTS (
          SELECT 1 FROM site_member m
          WHERE m.site_id = s.id AND m.person_id = actor
            AND m.deleted_at IS NULL AND 'Admin' = ANY (m.roles))));
END;
$$;

-- What was made since on these orders. It reads the foreign keys to
-- work_order, so a table added later counts without a change here.
CREATE FUNCTION hum_work_order_dependents(orders uuid[])
RETURNS TABLE (work_order_id uuid, kind text, record_id uuid)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  link record;
BEGIN
  FOR link IN
    SELECT t.relname AS name, a.attname AS col, EXISTS (
        SELECT 1 FROM pg_attribute d WHERE d.attrelid = t.oid AND d.attname = 'deleted_at'
      ) AS removable
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    CROSS JOIN LATERAL unnest(c.conkey, c.confkey) AS k (own, theirs)
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.own
    JOIN pg_attribute o ON o.attrelid = c.confrelid AND o.attnum = k.theirs AND o.attname = 'id'
    WHERE c.contype = 'f' AND c.confrelid = 'work_order'::regclass
      -- An order's own history is read below. A suggested duplicate is only a hint.
      AND t.relname NOT IN ('work_order_import', 'work_order_event', 'request_suggestion')
    ORDER BY 1, 2
  LOOP
    RETURN QUERY EXECUTE format(
      'SELECT x.%1$I, %2$L::text, x.id FROM %2$I x WHERE x.%1$I = ANY ($1)%3$s%4$s',
      link.col, link.name,
      CASE WHEN link.removable THEN ' AND x.deleted_at IS NULL' ELSE '' END,
      CASE link.name
        -- A follow-up that goes too doesn't count.
        WHEN 'work_order' THEN ' AND x.id <> ALL ($1)'
        -- A decided one made its own change, or none.
        WHEN 'agent_proposal' THEN ' AND x.status = ''waiting'''
        ELSE '' END) USING orders;
  END LOOP;
  -- Planning is an edit; work that began is a record of its own.
  RETURN QUERY SELECT e.work_order_id, 'work_order_event'::text, e.id
    FROM work_order_event e WHERE e.work_order_id = ANY (orders) AND e.kind <> 'created'
      AND e.to_status IN ('in_progress', 'on_hold', 'complete', 'closed');
  -- These name an order without a foreign key.
  RETURN QUERY SELECT x.work_order_id, 'purchase_order_allocation_job'::text, x.id
    FROM purchase_order_allocation_job x
    WHERE x.work_order_id = ANY (orders) AND x.deleted_at IS NULL;
  RETURN QUERY SELECT o.id, 'planner_week_baseline'::text, x.id
    FROM planner_week_baseline x
    CROSS JOIN LATERAL jsonb_array_elements(x.entries) AS entry
    JOIN work_order o ON o.id::text = entry ->> 'work_order_id'
    WHERE o.id = ANY (orders);
END;
$$;

-- What the live rows on an order lead to, such as a part reserved for it: every
-- foreign key they have to a kind an import can make. A bin leads to its part.
CREATE FUNCTION hum_work_order_links(work_order uuid)
RETURNS TABLE (kind text, record_id uuid)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  link record;
BEGIN
  FOR link IN
    SELECT DISTINCT t.relname AS name, a.attname AS col, f.attname AS target_col,
      c2.confrelid::regclass::text AS target, EXISTS (
        SELECT 1 FROM pg_attribute d WHERE d.attrelid = t.oid AND d.attname = 'deleted_at'
      ) AS removable
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    CROSS JOIN LATERAL unnest(c.conkey, c.confkey) AS k (own, theirs)
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.own
    JOIN pg_attribute o ON o.attrelid = c.confrelid AND o.attnum = k.theirs AND o.attname = 'id'
    JOIN pg_constraint c2 ON c2.conrelid = t.oid AND c2.contype = 'f' AND c2.confrelid IN
      ('asset'::regclass, 'location'::regclass, 'part'::regclass,
       'part_bin'::regclass, 'person'::regclass, 'pm'::regclass)
    CROSS JOIN LATERAL unnest(c2.conkey, c2.confkey) AS k2 (own, theirs)
    JOIN pg_attribute f ON f.attrelid = t.oid AND f.attnum = k2.own
    JOIN pg_attribute o2 ON o2.attrelid = c2.confrelid AND o2.attnum = k2.theirs AND o2.attname = 'id'
    WHERE c.contype = 'f' AND c.confrelid = 'work_order'::regclass AND t.relname <> 'work_order'
  LOOP
    RETURN QUERY EXECUTE format(
      CASE link.target
        WHEN 'part_bin' THEN
          'SELECT ''part''::text, b.part_id FROM %1$I x JOIN part_bin b ON b.id = x.%3$I WHERE x.%2$I = $1%5$s'
        ELSE 'SELECT %4$L::text, x.%3$I FROM %1$I x WHERE x.%2$I = $1 AND x.%3$I IS NOT NULL%5$s'
      END, link.name, link.col, link.target_col, link.target,
      CASE WHEN link.removable THEN ' AND x.deleted_at IS NULL' ELSE '' END) USING work_order;
  END LOOP;
END;
$$;

-- What undoing the batch would do now. It decides nothing about who may.
CREATE FUNCTION hum_work_order_undo_plan(
  batch uuid, OUT removed uuid[], OUT kept jsonb, OUT dependents jsonb
) LANGUAGE plpgsql STABLE AS $$
DECLARE
  cancelled uuid[];
BEGIN
  SELECT coalesce(array_agg(w.id ORDER BY i.sync_seq) FILTER (WHERE w.status <> 'cancelled'), '{}'),
         coalesce(array_agg(w.id ORDER BY i.sync_seq) FILTER (WHERE w.status = 'cancelled'), '{}')
    INTO removed, cancelled
  FROM work_order_import i JOIN work_order w ON w.id = i.work_order_id
  WHERE i.batch_id = batch AND w.undone_at IS NULL;

  WITH RECURSIVE stays (kind, id) AS (
    SELECT 'work_order', c.id FROM unnest(cancelled) AS c (id)
    UNION
    SELECT l.kind, l.id FROM stays s CROSS JOIN LATERAL (
      SELECT v.kind, v.id::uuid FROM work_order w CROSS JOIN LATERAL (
        VALUES ('asset', w.asset_id::text), ('location', w.location_id::text),
               ('pm', w.pm_id::text), ('person', w.lead_id::text)
        UNION ALL SELECT 'person', x FROM jsonb_array_elements_text(w.assignee_ids) x
        UNION ALL SELECT 'part', x ->> 'part_id'
          FROM jsonb_array_elements(w.planned_parts || w.pm_unplaced_parts) x
      ) AS v (kind, id) WHERE s.kind = 'work_order' AND w.id = s.id
      UNION ALL SELECT x.kind, x.record_id FROM hum_work_order_links(s.id) x
        WHERE s.kind = 'work_order'
      -- Its row names people it never assigned, such as one not invited yet.
      UNION ALL SELECT 'person', x.person_id
        FROM work_order_import i, jsonb_to_recordset(i.people) AS x (person_id uuid)
        WHERE s.kind = 'work_order' AND i.work_order_id = s.id
      UNION ALL SELECT v.kind, v.id FROM asset a CROSS JOIN LATERAL (
        VALUES ('asset', a.parent_id), ('location', a.location_id)
      ) AS v (kind, id) WHERE s.kind = 'asset' AND a.id = s.id
      UNION ALL SELECT 'location', p.parent_id FROM location p
        WHERE s.kind = 'location' AND p.id = s.id
      UNION ALL SELECT v.kind, v.id::uuid FROM pm CROSS JOIN LATERAL (
        VALUES ('asset', pm.asset_id::text), ('location', pm.location_id::text)
        UNION ALL SELECT 'asset', x ->> 'asset_id' FROM jsonb_array_elements(pm.checkpoints) x
        UNION ALL SELECT 'part', x ->> 'part_id' FROM jsonb_array_elements(pm.parts) x
      ) AS v (kind, id) WHERE s.kind = 'pm' AND pm.id = s.id
    ) AS l (kind, id)
    -- The database stamps each entry's source, so only what the batch made is its own.
    WHERE EXISTS (
      SELECT 1 FROM audit_entry e
      WHERE e.table_name = l.kind AND e.record_id = l.id AND e.action = 'create'
        AND e.source = 'import' AND e.source_id = batch)
  )
  SELECT coalesce(jsonb_agg(
      jsonb_build_object('kind', s.kind, 'id', s.id,
        'reason', CASE WHEN s.id = ANY (cancelled) THEN 'cancelled' ELSE 'linked' END)
      || CASE WHEN s.kind = 'work_order'
           THEN jsonb_build_object('source_id', i.source_id) ELSE '{}' END
      ORDER BY s.kind <> 'work_order', s.kind, i.sync_seq, s.id), '[]')
    INTO kept
  FROM stays s LEFT JOIN work_order_import i ON s.kind = 'work_order' AND i.work_order_id = s.id;

  SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.work_order_id, g.kind), '[]') INTO dependents
  FROM (
    SELECT d.work_order_id, d.kind, array_agg(DISTINCT d.record_id ORDER BY d.record_id) AS record_ids
    FROM (
      SELECT * FROM hum_work_order_dependents(removed)
      UNION ALL
      -- A phone's edit that still waits for a person, on an order that stays too.
      SELECT o.id, 'sync_conflict', c.id
      FROM sync_conflict c LEFT JOIN sync_change ch ON ch.change_id = c.change_id
      JOIN work_order o ON o.id = c.record_id
        OR o.id::text = lower(ch.payload -> 'fields' ->> 'work_order_id')
      WHERE (c.status = 'open' OR (c.route = 'review_queue' AND c.undo_until IS NOT NULL))
        AND c.deleted_at IS NULL AND o.id = ANY (removed || cancelled)
    ) d GROUP BY d.work_order_id, d.kind
  ) g;
END;
$$;

CREATE FUNCTION hum_work_order_import_undo_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  found_dependents jsonb;
BEGIN
  -- The importer's lock, then stock, then the orders by id: the order every
  -- other writer takes them in. Whoever adds to one of these orders waits here,
  -- or has ended and is seen below.
  PERFORM pg_advisory_xact_lock(hashtextextended('import:' || NEW.site_id::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('part-reservations:' || NEW.site_id::text, 0));
  PERFORM 1 FROM work_order w
    WHERE w.id IN (SELECT i.work_order_id FROM work_order_import i WHERE i.batch_id = NEW.batch_id)
      AND w.site_id = NEW.site_id
    ORDER BY w.id FOR UPDATE;
  PERFORM 1 FROM import_batch b
    WHERE b.id = NEW.batch_id AND b.site_id = NEW.site_id FOR UPDATE;
  IF NOT hum_import_undoer(NEW.batch_id, NEW.site_id) THEN
    RAISE EXCEPTION 'work_order_undo_refused';
  END IF;
  IF EXISTS (SELECT 1 FROM work_order_import_undo u WHERE u.batch_id = NEW.batch_id) THEN
    RAISE EXCEPTION 'work_order_undo_done';
  END IF;
  -- An import made before a restore is history (rule 31).
  IF EXISTS (SELECT 1 FROM work_order_import i WHERE i.batch_id = NEW.batch_id
             AND i.sync_seq <= (SELECT base_seq FROM sync_epoch)) THEN
    RAISE EXCEPTION 'work_order_undo_restored';
  END IF;
  SELECT p.removed, p.kept, p.dependents INTO NEW.removed, NEW.kept, found_dependents
  FROM hum_work_order_undo_plan(NEW.batch_id) p;
  IF NEW.removed = '{}' AND NEW.kept = '[]' THEN
    RAISE EXCEPTION 'work_order_undo_refused';
  END IF;
  IF found_dependents <> '[]' THEN
    RAISE EXCEPTION 'work_order_undo_blocked';
  END IF;
  NEW.sync_seq := nextval('hum_sync_seq');
  NEW.sync_txid := pg_current_xact_id();
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE FUNCTION hum_work_order_import_undo_apply() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE work_order w
  SET undone_at = NEW.created_at,
      deleted_at = CASE WHEN w.status <> 'cancelled' THEN NEW.created_at END
  FROM work_order_import i
  WHERE i.batch_id = NEW.batch_id AND w.id = i.work_order_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_a_work_order_import_undo_rules BEFORE INSERT ON work_order_import_undo
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_import_undo_rules();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON work_order_import_undo
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_work_order_import_undo_apply AFTER INSERT ON work_order_import_undo
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_import_undo_apply();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON work_order_import_undo
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON work_order_import_undo
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

-- Nothing new may name an undone order. A write that waited for the undo
-- finds the order gone; its foreign key alone would let it through. Each
-- argument is a column that names one.
CREATE FUNCTION hum_undone_work_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  link uuid;
  undone boolean;
BEGIN
  FOR i IN 0 .. TG_NARGS - 1 LOOP
    link := (to_jsonb(NEW) ->> TG_ARGV[i])::uuid;
    CONTINUE WHEN link IS NULL;
    CONTINUE WHEN TG_OP = 'UPDATE' AND (to_jsonb(OLD) ->> TG_ARGV[i])::uuid = link;
    SELECT w.undone_at IS NOT NULL INTO undone FROM work_order w WHERE w.id = link FOR KEY SHARE;
    IF undone THEN
      RAISE EXCEPTION 'work_order_kept';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

-- On every table with a foreign key to work_order; a later one adds its own.
DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT k.name, string_agg(quote_ident(k.col), ', ' ORDER BY k.col) AS cols,
           string_agg(quote_literal(k.col), ', ' ORDER BY k.col) AS args
    FROM (
      SELECT t.relname AS name, a.attname AS col
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      CROSS JOIN LATERAL unnest(c.conkey, c.confkey) AS k (own, theirs)
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.own
      JOIN pg_attribute o ON o.attrelid = c.confrelid AND o.attnum = k.theirs AND o.attname = 'id'
      WHERE c.contype = 'f' AND c.confrelid = 'work_order'::regclass
        AND t.relname <> 'work_order_import'
      UNION
      SELECT 'purchase_order_allocation_job', 'work_order_id'
    ) k GROUP BY k.name
  LOOP
    EXECUTE format('CREATE TRIGGER hum_undone_work_order BEFORE INSERT OR UPDATE OF %s ON %I
      FOR EACH ROW EXECUTE FUNCTION hum_undone_work_order(%s)', target.cols, target.name, target.args);
  END LOOP;
END;
$$;

-- 0192's, with only the undo of an import added.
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
