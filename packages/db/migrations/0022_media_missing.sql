-- WO rule 20 (#278): a photo or recording that can never arrive (the phone
-- was lost or broken first) is marked Missing with a reason by a
-- Supervisor, Manager or Admin at the site, so the work order may close.
-- The mark deletes nothing. If the file arrives later it still attaches,
-- even on a Closed work order: its verification clears the mark in the
-- same update, and the work order's status stays as it is.

ALTER TABLE media
  ADD COLUMN missing_at timestamptz,
  ADD COLUMN missing_by text,
  -- The marker's name then, so phones show it without a people list.
  ADD COLUMN missing_by_name text,
  -- The role they marked it in (the highest they hold of the three), for
  -- the row line `Marked missing by Sam Kim, Supervisor`.
  ADD COLUMN missing_by_role text
    CHECK (missing_by_role IN ('Supervisor', 'Manager', 'Admin')),
  ADD COLUMN missing_reason text
    CHECK (char_length(missing_reason) BETWEEN 1 AND 500 AND missing_reason ~ '\S'),
  ADD CONSTRAINT media_missing_whole CHECK (
    (missing_at IS NULL) = (missing_by IS NULL)
    AND (missing_at IS NULL) = (missing_by_name IS NULL)
    AND (missing_at IS NULL) = (missing_by_role IS NULL)
    AND (missing_at IS NULL) = (missing_reason IS NULL)),
  ADD CONSTRAINT media_missing_unverified CHECK (missing_at IS NULL OR verified_at IS NULL);

-- As 0021, with the mark, and a file now attaching to a Closed work order
-- (a Cancelled one still refuses it until #177 routes it to review). The
-- mark is set once, on a kept, unverified file of a work order that is not
-- Closed or Cancelled, and stamped with who, the role they acted in and
-- when from the actor and the audit context. It is
-- cleared only by the file's verification.
CREATE OR REPLACE FUNCTION hum_media_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  orders work_order%ROWTYPE;
  largest bigint;
  parts record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO orders FROM work_order WHERE id = NEW.work_order_id FOR SHARE;
    IF NOT FOUND OR orders.deleted_at IS NOT NULL OR orders.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'media_work_order_missing';
    END IF;
    IF orders.status = 'cancelled' THEN
      RAISE EXCEPTION 'work_order_locked';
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

  IF (NEW.site_id, NEW.work_order_id, NEW.kind, NEW.mime_type, NEW.byte_size,
      NEW.part_size, NEW.part_count, NEW.duration_ms, NEW.digest)
     IS DISTINCT FROM
     (OLD.site_id, OLD.work_order_id, OLD.kind, OLD.mime_type, OLD.byte_size,
      OLD.part_size, OLD.part_count, OLD.duration_ms, OLD.digest)
     OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at)
     OR (OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at)
     OR (OLD.purged_at IS NOT NULL
         AND (NEW.purged_at, NEW.purge_reason) IS DISTINCT FROM (OLD.purged_at, OLD.purge_reason))
     OR (NEW.deleted_at IS NOT NULL AND NEW.purged_at IS NULL) THEN
    RAISE EXCEPTION 'media_fixed';
  END IF;

  IF OLD.missing_at IS NULL AND NEW.missing_at IS NOT NULL THEN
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

-- WO rule 20: Close waits only for a live file that is neither verified nor
-- marked Missing.
CREATE OR REPLACE FUNCTION hum_work_order_media_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status <> 'closed' AND EXISTS (
    SELECT 1 FROM media m
    WHERE m.work_order_id = NEW.id AND m.deleted_at IS NULL
      AND m.purged_at IS NULL AND m.verified_at IS NULL AND m.missing_at IS NULL) THEN
    RAISE EXCEPTION 'work_order_media_uploading';
  END IF;
  RETURN NEW;
END;
$$;
