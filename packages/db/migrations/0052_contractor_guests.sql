-- Contractor guests (#176; Assets rule 8, Foundation rules 8 and 10). A
-- guest is a kind of login, never a role: a guest holds no site or company
-- role, belongs to one site through `site_guest`, and reaches only the work
-- orders that list them in `assignee_ids`. Access ends through the person's
-- usual `access_ended_at` (sessions end, sign-in stops, `access_generation`
-- goes up) on the earlier of the end date and the Close of their last
-- assigned work order.

ALTER TABLE login
  ADD COLUMN kind text NOT NULL DEFAULT 'staff' CHECK (kind IN ('staff', 'guest'));

-- One per guest. `ends_on` is the last day of access in the site's time
-- zone. `ended_reason` says why Hum ended it; null with access ended means a
-- person ended it (person.access_ended_by).
CREATE TABLE site_guest (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  ends_on date NOT NULL,
  ended_reason text CHECK (ended_reason IN ('end_date', 'last_work_closed')),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT site_guest_once UNIQUE (person_id)
);
CREATE INDEX site_guest_site_sync_idx ON site_guest (site_id, sync_seq);

-- The moment a guest's access ends by date: the start of the day after
-- `ends_on` in the site's time zone.
CREATE FUNCTION hum_guest_ends_at(g site_guest) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  SELECT (g.ends_on + 1)::timestamp AT TIME ZONE s.time_zone
  FROM site s WHERE s.id = g.site_id
$$;

CREATE FUNCTION hum_is_guest(who text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM login l WHERE l.person_id::text = who AND l.kind = 'guest')
$$;

-- A guest of the site whose access stands now: not ended, not past the end
-- date (whether or not the sweep has recorded it yet).
CREATE FUNCTION hum_site_guest(site uuid, who text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM site_guest g
    JOIN site s ON s.id = g.site_id AND s.deleted_at IS NULL
    JOIN person p ON p.id = g.person_id
    JOIN login l ON l.person_id = p.id AND l.kind = 'guest' AND l.deleted_at IS NULL
    WHERE g.site_id = site AND g.person_id::text = who AND g.deleted_at IS NULL
      AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
      AND clock_timestamp() < hum_guest_ends_at(g))
$$;

-- A login's kind never changes, so a staff login is never turned into a
-- guest (or back) and one email stays one person (Foundation rule 10).
-- A guest holds no role.
CREATE FUNCTION hum_login_kind_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.kind IS DISTINCT FROM OLD.kind THEN
    RAISE EXCEPTION 'login_kind_fixed';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.kind = 'guest' AND (
       EXISTS (SELECT 1 FROM person p WHERE p.id = NEW.person_id AND p.company_role IS NOT NULL)
       OR EXISTS (SELECT 1 FROM site_member m
                  WHERE m.person_id = NEW.person_id::text AND m.deleted_at IS NULL)) THEN
    RAISE EXCEPTION 'guest_has_roles';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_login_kind_rules BEFORE INSERT OR UPDATE ON login
  FOR EACH ROW EXECUTE FUNCTION hum_login_kind_rules();

-- No site membership of any kind for a guest: `siteVisibleTo` counts even a
-- membership with no role.
CREATE FUNCTION hum_site_member_not_guest() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.deleted_at IS NULL AND hum_is_guest(NEW.person_id) THEN
    RAISE EXCEPTION 'guest_has_roles';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_site_member_not_guest BEFORE INSERT OR UPDATE ON site_member
  FOR EACH ROW EXECUTE FUNCTION hum_site_member_not_guest();

CREATE FUNCTION hum_person_guest_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.company_role IS NOT NULL AND hum_is_guest(NEW.id::text) THEN
    RAISE EXCEPTION 'guest_has_roles';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_person_guest_rules BEFORE UPDATE ON person
  FOR EACH ROW EXECUTE FUNCTION hum_person_guest_rules();

-- A guest row belongs to a guest login of the site's organisation; its site
-- and person never change and it is never removed. Only Hum sets why access
-- ended.
CREATE FUNCTION hum_site_guest_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM login l JOIN site s ON s.id = NEW.site_id
      WHERE l.person_id = NEW.person_id AND l.kind = 'guest'
        AND l.organisation_id = s.organisation_id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'site_guest_not_guest';
    END IF;
    IF NEW.ended_reason IS NOT NULL THEN
      RAISE EXCEPTION 'site_guest_reason_by_hum';
    END IF;
  ELSE
    IF (NEW.site_id, NEW.person_id) IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
      RAISE EXCEPTION 'site_guest_fixed';
    END IF;
    IF NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'site_guest_kept';
    END IF;
    IF NEW.ended_reason IS NOT NULL AND NEW.ended_reason IS DISTINCT FROM OLD.ended_reason
       AND hum_current_actor() <> 'system:guest-access' THEN
      RAISE EXCEPTION 'site_guest_reason_by_hum';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_site_guest_rules BEFORE INSERT OR UPDATE ON site_guest
  FOR EACH ROW EXECUTE FUNCTION hum_site_guest_rules();
SELECT hum_attach_record_table('site_guest');

-- Ends a guest's access when it holds, as Hum. The end date wins whenever it
-- has passed, whatever `reason` asked: access ended at its cutoff (the start
-- of the day after `ends_on` at the site, so the day itself is included),
-- and that cutoff is the time stored, so a last Close that reaches Hum after
-- the date but before the sweep records the earlier end. Otherwise
-- `last_work_closed` holds when every work order assigned to them that isn't
-- Cancelled is Closed and at least one is: Cancelled work neither keeps
-- access open nor ends it, and a guest with no active work keeps access
-- until the end date. The same steps as an Admin ending access (Foundation
-- rule 10): every session ends, the link is cleared and `access_generation`
-- goes up, so entries queued before the end reach the review queue (WO rule
-- 18). Locks the person first, so a close, an expiry and a push or sign-in
-- on the same guest run one at a time, and checks again under the lock;
-- true when it ended access. Writes as `system:guest-access` and puts the
-- caller's actor and audit context back.
CREATE FUNCTION hum_end_guest_access(who uuid, reason text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  g site_guest%ROWTYPE;
  cutoff timestamptz;
  why text;
  ended timestamptz;
  keys text[] := ARRAY['hum.actor', 'hum.actor_role', 'hum.actor_company_role',
    'hum.source', 'hum.device_id', 'hum.change_id', 'hum.made_at',
    'hum.made_offline', 'hum.reason'];
  saved text[];
  k text;
BEGIN
  IF reason NOT IN ('end_date', 'last_work_closed') THEN
    RAISE EXCEPTION 'site_guest_reason_invalid';
  END IF;
  PERFORM 1 FROM person WHERE id = who FOR NO KEY UPDATE;
  SELECT g0.* INTO g FROM site_guest g0
    JOIN person p ON p.id = g0.person_id
    JOIN login l ON l.person_id = p.id AND l.kind = 'guest'
    WHERE g0.person_id = who AND p.access_ended_at IS NULL AND p.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  cutoff := hum_guest_ends_at(g);
  IF clock_timestamp() >= cutoff THEN
    why := 'end_date';
    ended := cutoff;
  ELSIF reason = 'end_date' THEN
    RETURN false;
  ELSIF EXISTS (SELECT 1 FROM work_order w
                WHERE w.site_id = g.site_id AND w.assignee_ids ? who::text
                  AND w.status NOT IN ('closed', 'cancelled'))
     OR NOT EXISTS (SELECT 1 FROM work_order w
                    WHERE w.site_id = g.site_id AND w.assignee_ids ? who::text
                      AND w.status = 'closed') THEN
    RETURN false;
  ELSE
    why := 'last_work_closed';
    ended := clock_timestamp();
  END IF;

  saved := ARRAY(SELECT coalesce(current_setting(x, true), '') FROM unnest(keys) x);
  FOREACH k IN ARRAY keys LOOP
    PERFORM set_config(k, '', true);
  END LOOP;
  PERFORM set_config('hum.actor', 'system:guest-access', true);
  PERFORM set_config('hum.source', 'hum', true);

  UPDATE person SET access_ended_at = ended,
                    access_ended_by = 'system:guest-access',
                    access_generation = access_generation + 1
    WHERE id = who;
  UPDATE site_guest SET ended_reason = why WHERE id = g.id;
  UPDATE auth_session SET deleted_at = clock_timestamp(), ended_reason = 'access_ended'
    WHERE person_id = who AND deleted_at IS NULL;
  UPDATE login SET link_hash = NULL, link_kind = NULL, link_expires_at = NULL
    WHERE person_id = who AND link_hash IS NOT NULL;

  FOR i IN 1 .. array_length(keys, 1) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN true;
END;
$$;

-- Closing a work order ends access for each guest on it whose last assigned
-- work order it was, in the same transaction, guests in id order.
CREATE FUNCTION hum_work_order_closes_guests() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM hum_end_guest_access(v::uuid, 'last_work_closed')
  FROM (SELECT v FROM jsonb_array_elements_text(NEW.assignee_ids) v
        WHERE hum_is_guest(v) ORDER BY v) guests;
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_z_work_order_closes_guests AFTER UPDATE OF status ON work_order
  FOR EACH ROW WHEN (NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed')
  EXECUTE FUNCTION hum_work_order_closes_guests();

-- 0027's plan rules, restated with one change: an assigned person may also
-- be a guest of the site whose access stands (#176), share-locked so a
-- concurrent end of their access is ordered before or after the
-- assignment. The lead stays a site worker (WO rule 8) and so do crews.
CREATE OR REPLACE FUNCTION hum_work_order_plan_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift site_shift%ROWTYPE;
  crew site_crew%ROWTYPE;
  people_changed boolean := TG_OP = 'INSERT'
    OR (NEW.lead_id, NEW.assignee_ids) IS DISTINCT FROM (OLD.lead_id, OLD.assignee_ids);
  schedule_changed boolean := TG_OP = 'INSERT'
    OR (NEW.scheduled_day, NEW.scheduled_shift_id)
       IS DISTINCT FROM (OLD.scheduled_day, OLD.scheduled_shift_id);
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IN ('closed', 'cancelled')
     AND (NEW.lead_id, NEW.assignee_ids, NEW.crew_id, NEW.scheduled_day,
          NEW.scheduled_shift_id, NEW.scheduled_start_time)
         IS DISTINCT FROM
         (OLD.lead_id, OLD.assignee_ids, OLD.crew_id, OLD.scheduled_day,
          OLD.scheduled_shift_id, OLD.scheduled_start_time) THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF (NEW.scheduled_day IS NULL) <> (NEW.scheduled_shift_id IS NULL)
     OR (NEW.scheduled_start_time IS NOT NULL AND NEW.scheduled_day IS NULL) THEN
    RAISE EXCEPTION 'work_order_schedule_incomplete';
  END IF;
  IF NEW.status = 'scheduled' AND NEW.scheduled_day IS NULL THEN
    RAISE EXCEPTION 'work_order_needs_schedule';
  END IF;
  IF people_changed THEN
    IF NEW.lead_id IS NOT NULL AND NEW.assignee_ids ? NEW.lead_id::text THEN
      RAISE EXCEPTION 'work_order_lead_twice';
    END IF;
    PERFORM 1 FROM person p
      WHERE p.id::text IN (
        SELECT v FROM jsonb_array_elements_text(NEW.assignee_ids) v
        WHERE (TG_OP = 'INSERT' OR NOT OLD.assignee_ids ? v) AND hum_is_guest(v))
      ORDER BY p.id FOR SHARE;
    IF (NEW.lead_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.lead_id IS DISTINCT FROM OLD.lead_id)
        AND NOT hum_site_worker(NEW.site_id, NEW.lead_id::text))
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(NEW.assignee_ids) v
         WHERE (TG_OP = 'INSERT' OR NOT OLD.assignee_ids ? v)
           AND NOT hum_site_worker(NEW.site_id, v)
           AND NOT hum_site_guest(NEW.site_id, v)) THEN
      RAISE EXCEPTION 'work_order_person_invalid';
    END IF;
  END IF;
  IF NEW.crew_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.crew_id IS DISTINCT FROM OLD.crew_id) THEN
    SELECT * INTO crew FROM site_crew WHERE id = NEW.crew_id FOR SHARE;
    IF NOT FOUND OR crew.site_id <> NEW.site_id OR crew.deleted_at IS NOT NULL
       OR crew.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'work_order_crew_invalid';
    END IF;
  END IF;
  IF NEW.scheduled_shift_id IS NOT NULL AND schedule_changed THEN
    SELECT * INTO shift FROM site_shift WHERE id = NEW.scheduled_shift_id FOR SHARE;
    IF NOT FOUND OR shift.site_id <> NEW.site_id OR shift.deleted_at IS NOT NULL
       OR shift.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'work_order_shift_invalid';
    END IF;
    IF NOT hum_shift_works_on(shift, NEW.scheduled_day) THEN
      RAISE EXCEPTION 'work_order_shift_off';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 0040's time rules, restated with one change: a guest logs their own time
-- only on a work order assigned to them, while their access stands (#176).
CREATE OR REPLACE FUNCTION hum_work_order_time_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  h work_order_hold%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'work_order_time_kept';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.hold_id IS NOT NULL THEN
    SELECT * INTO h FROM work_order_hold WHERE id = NEW.hold_id;
    IF NOT FOUND OR h.work_order_id <> NEW.work_order_id THEN
      RAISE EXCEPTION 'work_order_time_invalid';
    END IF;
  END IF;
  IF w.status IN ('closed', 'cancelled') AND NOT EXISTS (
    SELECT 1 FROM sync_conflict c
    WHERE c.route = 'review_queue' AND c.table_name = 'work_order_time'
      AND c.client_person_id = NEW.person_id::text
      AND (c.record_id = NEW.id OR (
        NEW.kind = 'stop' AND h.end_kind IS DISTINCT FROM 'undone'
        AND NEW.ended_at = h.started_at AND EXISTS (
          SELECT 1 FROM work_order_time t
          WHERE t.id = c.record_id AND t.kind = 'start'
            AND t.work_order_id = NEW.work_order_id AND t.person_id = NEW.person_id
            AND t.sync_txid = pg_current_xact_id() AND t.started_at < h.started_at
        )
      ))
  ) THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF coalesce(NEW.ended_at, NEW.started_at) > clock_timestamp() + interval '5 minutes' THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.stop_reason = 'completed' AND w.status <> 'complete' THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.person_id::text <> actor
     AND NOT (NEW.kind = 'stop' AND NEW.hold_id IS NOT NULL AND h.created_by = actor)
     AND NOT (NEW.kind = 'stop' AND NEW.stop_reason = 'completed'
       AND EXISTS (
         SELECT 1 FROM work_order_event e
         WHERE e.work_order_id = NEW.work_order_id AND e.to_status = 'complete'
           AND e.created_by = actor AND e.sync_txid = pg_current_xact_id()
       )
       AND EXISTS (
         SELECT 1 FROM work_order_time s
         WHERE s.work_order_id = NEW.work_order_id AND s.person_id = NEW.person_id
           AND s.kind = 'start' AND s.started_at <= NEW.ended_at
           AND NOT EXISTS (
             SELECT 1 FROM work_order_time t
             LEFT JOIN work_order_hold th ON th.id = t.hold_id
             WHERE t.work_order_id = s.work_order_id AND t.person_id = s.person_id
               AND t.kind = 'stop' AND t.ended_at <= NEW.ended_at
               AND (t.ended_at > s.started_at OR (
                 t.ended_at = s.started_at AND t.created_at > s.created_at
               ))
               AND th.end_kind IS DISTINCT FROM 'undone'
           )
       )) THEN
    RAISE EXCEPTION 'work_order_time_not_own';
  END IF;
  IF NEW.person_id::text = actor AND NOT hum_site_worker(NEW.site_id, actor)
     AND NOT (hum_site_guest(NEW.site_id, actor) AND w.assignee_ids ? actor) THEN
    RAISE EXCEPTION 'work_order_not_assigned';
  END IF;
  RETURN NEW;
END;
$$;
