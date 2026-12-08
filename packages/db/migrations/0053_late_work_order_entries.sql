-- Late work order entries (#177; WO rules 18 and 20, Roles rule 8). Three
-- more ways an entry is late: its work order was marked Complete by someone
-- else before the author's device saw it (`completed`), its work order's
-- asset is Retired (`retired`, judged before Closed), and a file made for a
-- work order that is Cancelled, on a Retired asset, or queued before its
-- author's access ended. Nothing here writes a late entry: it waits in the
-- review queue until a Supervisor, Manager or Admin accepts it.

ALTER TABLE sync_conflict DROP CONSTRAINT sync_conflict_late_reason_check;
ALTER TABLE sync_conflict ADD CONSTRAINT sync_conflict_late_reason_check
  CHECK (late_reason IN ('retired', 'access_ended', 'closed', 'cancelled',
                         'completed', 'signed_off'));

-- The late entry whose accept Hum is writing in this transaction, or none.
-- The server names it in `hum.review_accept` only while it applies a
-- Supervisor's, Manager's or Admin's accept (`applyAsAuthor`), and only an
-- entry still open (the decision's check) or accepted counts: a pending
-- entry, a rejected one or a bare review row lets nothing through.
CREATE FUNCTION hum_accepting(tbl text, id uuid, who text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM sync_conflict c
    WHERE c.id::text = nullif(current_setting('hum.review_accept', true), '')
      AND c.route = 'review_queue'
      AND (c.status = 'open' OR c.resolution = 'accepted')
      AND c.client_person_id = who
      AND (tbl IS NULL OR (c.table_name = tbl AND c.record_id = id)))
$$;

-- Whether `who` acts as a guest on work at `site`: a guest whose access
-- stands, or a guest of that site whose accepted late entry Hum is writing
-- now (Roles rule 8, WO rule 18). An ended guest never writes on their own.
CREATE FUNCTION hum_guest_on_work(site uuid, who text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT hum_site_guest(site, who)
      OR (hum_accepting(NULL, NULL, who)
          AND EXISTS (SELECT 1 FROM site_guest g
                      JOIN login l ON l.person_id = g.person_id AND l.kind = 'guest'
                      JOIN sync_conflict c
                        ON c.id::text = current_setting('hum.review_accept', true)
                      WHERE g.person_id::text = who AND g.site_id = site
                        AND c.site_id = site))
$$;

-- The site of the guest whose session this is, when that session was ended
-- by the end of their access now in force (#177): any end, the end date, the
-- last Close or an Admin's, and never one from an earlier end a restore
-- undid. Null for every other session. It grants no read and no ordinary
-- write: only the ended guest intake takes it, to keep queued assigned work
-- in the review queue.
CREATE FUNCTION hum_ended_guest_site(session uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT g.site_id FROM auth_session s
  JOIN person p ON p.id = s.person_id
  JOIN login l ON l.person_id = p.id AND l.kind = 'guest' AND l.deleted_at IS NULL
  JOIN site_guest g ON g.person_id = p.id AND g.deleted_at IS NULL
  WHERE s.id = session AND s.ended_reason = 'access_ended'
    AND s.deleted_at IS NOT NULL
    AND p.access_ended_at IS NOT NULL AND p.deleted_at IS NULL
    AND s.deleted_at >= (
      SELECT max(a.created_at) FROM audit_entry a
      WHERE a.table_name = 'person' AND a.record_id = p.id
        AND a.after_value ->> 'access_ended_at' IS NOT NULL
        AND a.before_value ->> 'access_ended_at' IS NULL)
$$;

-- As 0026, with one change: a file for a Cancelled work order is taken only
-- while Hum writes its author's accepted late entry for that file, with the
-- status unchanged (WO rule 18; a Closed one still takes any file and an
-- already attached Missing file still arrives by its parts, WO rule 20).
CREATE OR REPLACE FUNCTION hum_media_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  orders work_order%ROWTYPE;
  asked request%ROWTYPE;
  largest bigint;
  most integer;
  parts record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.request_id IS NOT NULL THEN
      SELECT * INTO asked FROM request WHERE id = NEW.request_id FOR UPDATE;
      IF NOT FOUND OR asked.deleted_at IS NOT NULL OR asked.site_id <> NEW.site_id
         OR asked.created_by <> actor THEN
        RAISE EXCEPTION 'media_request_missing';
      END IF;
      IF asked.state <> 'sent' THEN
        RAISE EXCEPTION 'request_decided';
      END IF;
      SELECT request_photo_limit INTO most FROM site WHERE id = NEW.site_id;
      IF (SELECT count(*) FROM media WHERE request_id = NEW.request_id) >= most THEN
        RAISE EXCEPTION 'request_too_many_photos';
      END IF;
    ELSE
      SELECT * INTO orders FROM work_order WHERE id = NEW.work_order_id FOR SHARE;
      IF NOT FOUND OR orders.deleted_at IS NOT NULL OR orders.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'media_work_order_missing';
      END IF;
      IF orders.status = 'cancelled'
         AND NOT hum_accepting('media', NEW.id, actor) THEN
        RAISE EXCEPTION 'work_order_locked';
      END IF;
    END IF;
    SELECT max_file_bytes INTO largest FROM site WHERE id = NEW.site_id;
    IF NEW.byte_size > largest THEN
      RAISE EXCEPTION 'file_too_large';
    END IF;
    NEW.verified_at := NULL;
    NEW.purged_at := NULL;
    NEW.purge_reason := NULL;
    NEW.deleted_at := NULL;
    NEW.missing_at := NULL;
    NEW.missing_by := NULL;
    NEW.missing_by_name := NULL;
    NEW.missing_by_role := NULL;
    NEW.missing_reason := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.site_id, NEW.work_order_id, NEW.request_id, NEW.kind, NEW.mime_type,
      NEW.byte_size, NEW.part_size, NEW.part_count, NEW.duration_ms, NEW.digest)
     IS DISTINCT FROM
     (OLD.site_id, OLD.work_order_id, OLD.request_id, OLD.kind, OLD.mime_type,
      OLD.byte_size, OLD.part_size, OLD.part_count, OLD.duration_ms, OLD.digest)
     OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at)
     OR (OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at)
     OR (OLD.purged_at IS NOT NULL
         AND (NEW.purged_at, NEW.purge_reason) IS DISTINCT FROM (OLD.purged_at, OLD.purge_reason))
     OR (NEW.deleted_at IS NOT NULL AND NEW.purged_at IS NULL) THEN
    RAISE EXCEPTION 'media_fixed';
  END IF;

  IF OLD.missing_at IS NULL AND NEW.missing_at IS NOT NULL THEN
    IF OLD.request_id IS NOT NULL THEN
      RAISE EXCEPTION 'media_work_order_missing';
    END IF;
    IF OLD.deleted_at IS NOT NULL OR OLD.purged_at IS NOT NULL
       OR NEW.deleted_at IS NOT NULL OR NEW.purged_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_gone';
    END IF;
    IF OLD.verified_at IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_verified';
    END IF;
    SELECT * INTO orders FROM work_order WHERE id = OLD.work_order_id FOR SHARE;
    IF orders.status IN ('closed', 'cancelled') THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    NEW.missing_at := now();
    NEW.missing_by := actor;
    NEW.missing_by_name := hum_actor_name(actor);
    NEW.missing_by_role := nullif(current_setting('hum.actor_role', true), '');
  ELSIF OLD.missing_at IS NOT NULL AND NEW.missing_at IS NULL THEN
    IF OLD.verified_at IS NOT NULL OR NEW.verified_at IS NULL THEN
      RAISE EXCEPTION 'media_fixed';
    END IF;
  ELSIF (NEW.missing_at, NEW.missing_by, NEW.missing_by_name, NEW.missing_by_role,
         NEW.missing_reason)
        IS DISTINCT FROM
        (OLD.missing_at, OLD.missing_by, OLD.missing_by_name, OLD.missing_by_role,
         OLD.missing_reason) THEN
    RAISE EXCEPTION 'media_already_missing';
  END IF;

  IF OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL THEN
    IF actor <> OLD.created_by OR NEW.purged_at IS NOT NULL THEN
      RAISE EXCEPTION 'media_fixed';
    END IF;
    SELECT count(*) AS n, coalesce(sum(p.byte_size), 0) AS bytes,
           encode(sha256(coalesce(string_agg(decode(p.sha256, 'hex'), ''::bytea
                                             ORDER BY p.part_index), ''::bytea)), 'hex') AS digest
      INTO parts FROM media_part p WHERE p.media_id = OLD.id AND p.data IS NOT NULL;
    IF parts.n <> OLD.part_count OR parts.bytes <> OLD.byte_size THEN
      RAISE EXCEPTION 'media_parts_missing';
    END IF;
    IF parts.digest <> OLD.digest THEN
      RAISE EXCEPTION 'media_digest_mismatch';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- As 0052, with two changes: time on a Closed or Cancelled work order is
-- filed only while Hum writes the accepted late entry it belongs to (a bare
-- review row, pending or rejected, no longer lets it in), and a guest's own
-- time is filed the same way on a work order assigned to them after their
-- access ended (Roles rule 8, WO rule 18).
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
      AND c.id::text = nullif(current_setting('hum.review_accept', true), '')
      AND (c.status = 'open' OR c.resolution = 'accepted')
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
     AND NOT (w.assignee_ids ? actor AND (
       hum_site_guest(NEW.site_id, actor)
       OR (hum_guest_on_work(NEW.site_id, actor)
           AND hum_accepting('work_order_time', NEW.id, actor)))) THEN
    RAISE EXCEPTION 'work_order_not_assigned';
  END IF;
  RETURN NEW;
END;
$$;
