-- Purchase-order photos use their comment as the sole owner. Work-order
-- comment photos still declare their work order, and request photos their request.
ALTER TABLE media
  DROP CONSTRAINT media_one_owner,
  DROP CONSTRAINT media_comment_photo,
  ADD CONSTRAINT media_one_owner CHECK (
    num_nonnulls(work_order_id, request_id) = 1
    OR (work_order_id IS NULL AND request_id IS NULL AND comment_id IS NOT NULL)),
  ADD CONSTRAINT media_comment_photo CHECK (
    comment_id IS NULL OR (kind = 'photo' AND request_id IS NULL));

CREATE OR REPLACE FUNCTION hum_media_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  orders work_order%ROWTYPE;
  asked request%ROWTYPE;
  noted comment%ROWTYPE;
  largest bigint;
  most integer;
  parts record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.work_order_id IS NULL AND NEW.request_id IS NULL THEN
      SELECT * INTO noted FROM comment WHERE id = NEW.comment_id;
      IF NOT FOUND OR noted.purchase_order_id IS NULL
         OR noted.site_id <> NEW.site_id OR noted.created_by <> actor THEN
        RAISE EXCEPTION 'media_comment_missing';
      END IF;
    ELSIF NEW.request_id IS NOT NULL THEN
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
      IF NEW.comment_id IS NOT NULL THEN
        SELECT * INTO noted FROM comment WHERE id = NEW.comment_id;
        IF NOT FOUND OR noted.work_order_id IS DISTINCT FROM NEW.work_order_id
           OR noted.site_id <> NEW.site_id OR noted.created_by <> actor THEN
          RAISE EXCEPTION 'media_comment_missing';
        END IF;
      ELSIF orders.status IN ('closed', 'cancelled')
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

  IF (NEW.site_id, NEW.work_order_id, NEW.request_id, NEW.comment_id, NEW.kind,
      NEW.mime_type, NEW.byte_size, NEW.part_size, NEW.part_count, NEW.duration_ms,
      NEW.digest)
     IS DISTINCT FROM
     (OLD.site_id, OLD.work_order_id, OLD.request_id, OLD.comment_id, OLD.kind,
      OLD.mime_type, OLD.byte_size, OLD.part_size, OLD.part_count, OLD.duration_ms,
      OLD.digest)
     OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at)
     OR (OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at)
     OR (OLD.purged_at IS NOT NULL
         AND (NEW.purged_at, NEW.purge_reason) IS DISTINCT FROM (OLD.purged_at, OLD.purge_reason))
     OR (NEW.deleted_at IS NOT NULL AND NEW.purged_at IS NULL) THEN
    RAISE EXCEPTION 'media_fixed';
  END IF;

  IF OLD.missing_at IS NULL AND NEW.missing_at IS NOT NULL THEN
    IF OLD.work_order_id IS NULL THEN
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
