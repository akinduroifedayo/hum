-- Comments, mentions and messages to the requester (#415, Comments rules
-- 1 to 11). A comment sits on one work order, request or asset and is only
-- ever added to: `comment` is the thread entry and `comment_version` every
-- body it has had (the post, each edit, a withdrawal). Nothing changes or is
-- deleted, so a comment never clashes and never goes to the Conflict Inbox
-- (rule 5). Only a person comments, never Hum's AI or a system actor
-- (rule 10). A comment on Closed or Cancelled work, or on a Retired asset,
-- attaches as normal and changes nothing else (rule 7).

CREATE TABLE comment (
  -- Made on the device, so a replay names the same comment.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid REFERENCES work_order (id),
  request_id uuid REFERENCES request (id),
  asset_id uuid REFERENCES asset (id),
  CONSTRAINT comment_one_record CHECK (num_nonnulls(work_order_id, request_id, asset_id) = 1),
  -- A Planner's message to the requester, shown on the status page (rule 8).
  to_requester boolean NOT NULL DEFAULT false,
  CONSTRAINT comment_to_requester CHECK (NOT to_requester OR request_id IS NOT NULL),
  -- Who posted it and the role they acted in then; a guest has no role.
  author_name text NOT NULL DEFAULT '',
  author_role text,
  -- When it was made, by the device's clock (never later than Hum's).
  made_at timestamptz NOT NULL,
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  -- When it reached Hum: the edit window counts from here (rule 6).
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX comment_site_sync_idx ON comment (site_id, sync_seq);
CREATE INDEX comment_work_order_idx ON comment (work_order_id) WHERE work_order_id IS NOT NULL;
CREATE INDEX comment_request_idx ON comment (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX comment_asset_idx ON comment (asset_id) WHERE asset_id IS NOT NULL;
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON comment
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON comment
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON comment
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

CREATE TABLE comment_version (
  -- Made on the device. The post's version shares the comment's id.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  comment_id uuid NOT NULL REFERENCES comment (id),
  -- 1 for the post, then one more for each version to reach Hum.
  number integer NOT NULL CHECK (number >= 1),
  CONSTRAINT comment_version_number UNIQUE (comment_id, number),
  kind text NOT NULL CHECK (kind IN ('post', 'edit', 'withdraw')),
  CONSTRAINT comment_version_post_id CHECK (kind <> 'post' OR id = comment_id),
  -- The words, trimmed; none for a withdrawal.
  body text CHECK (
    body = btrim(body,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND char_length(body) BETWEEN 1 AND 4000
  ),
  CONSTRAINT comment_version_body CHECK ((kind = 'withdraw') = (body IS NULL)),
  -- `[{ kind: person | crew, id, label, at }]`: each a reader of the record
  -- when the version reached Hum, `at` the UTF-16 offset of `@label`.
  mentions jsonb NOT NULL DEFAULT '[]',
  CONSTRAINT comment_version_mentions CHECK (
    jsonb_typeof(mentions) = 'array' AND (kind <> 'withdraw' OR mentions = '[]'::jsonb)),
  author_name text NOT NULL DEFAULT '',
  made_at timestamptz NOT NULL,
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX comment_version_site_sync_idx ON comment_version (site_id, sync_seq);
CREATE INDEX comment_version_comment_idx ON comment_version (comment_id, number);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON comment_version
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON comment_version
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON comment_version
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- Whether `actor` is a person (a person's id) writing as themselves, never
-- Hum, an anonymous requester, or an import, sensor feed or agent acting
-- with a person's id (the `hum.source` check, as readiness marks do).
CREATE FUNCTION hum_actor_is_person(actor text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('hum.source', true), ''), 'person') = 'person'
    AND actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND EXISTS (SELECT 1 FROM person p WHERE p.id = actor::uuid)
$$;

-- Every writer of a comment: a person, on a live record at the comment's
-- site, whatever its status. Who, their role and when are stamped here.
CREATE FUNCTION hum_comment_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
BEGIN
  IF NOT hum_actor_is_person(actor) THEN
    RAISE EXCEPTION 'comment_needs_person';
  END IF;
  IF NOT (
    (NEW.work_order_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM work_order w WHERE w.id = NEW.work_order_id
        AND w.site_id = NEW.site_id AND w.deleted_at IS NULL))
    OR (NEW.request_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM request r WHERE r.id = NEW.request_id
        AND r.site_id = NEW.site_id AND r.deleted_at IS NULL))
    OR (NEW.asset_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM asset a WHERE a.id = NEW.asset_id
        AND a.site_id = NEW.site_id AND a.deleted_at IS NULL))) THEN
    RAISE EXCEPTION 'comment_record_missing';
  END IF;
  NEW.author_name := hum_actor_name(actor);
  NEW.author_role := nullif(current_setting('hum.actor_role', true), '');
  -- Hum's clock, whatever the writer sent: the edit window counts from it.
  NEW.created_at := clock_timestamp();
  NEW.made_at := least(coalesce(NEW.made_at, NEW.created_at), NEW.created_at);
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_comment_rules BEFORE INSERT ON comment
  FOR EACH ROW EXECUTE FUNCTION hum_comment_rules();

-- Every writer of a version: the comment's author, in order under the
-- comment's row lock. The post is number 1; an edit reaches Hum within 15
-- minutes of the comment; a withdrawal is always taken and is the last.
CREATE FUNCTION hum_comment_version_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  noted comment%ROWTYPE;
BEGIN
  IF NOT hum_actor_is_person(actor) THEN
    RAISE EXCEPTION 'comment_needs_person';
  END IF;
  SELECT * INTO noted FROM comment WHERE id = NEW.comment_id FOR UPDATE;
  IF NOT FOUND OR noted.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'comment_record_missing';
  END IF;
  IF noted.created_by <> actor THEN
    RAISE EXCEPTION 'comment_not_author';
  END IF;
  IF EXISTS (SELECT 1 FROM comment_version v
             WHERE v.comment_id = NEW.comment_id AND v.kind = 'withdraw') THEN
    RAISE EXCEPTION 'comment_withdrawn';
  END IF;
  NEW.number := coalesce(
    (SELECT max(v.number) FROM comment_version v WHERE v.comment_id = NEW.comment_id), 0) + 1;
  IF NEW.kind = 'post' AND NEW.number <> 1 THEN
    RAISE EXCEPTION 'comment_post_twice';
  END IF;
  IF NEW.kind <> 'post' AND NEW.number = 1 THEN
    RAISE EXCEPTION 'comment_post_missing';
  END IF;
  IF NEW.kind = 'edit' AND clock_timestamp() > noted.created_at + interval '15 minutes' THEN
    RAISE EXCEPTION 'comment_edit_window';
  END IF;
  NEW.author_name := hum_actor_name(actor);
  NEW.created_at := clock_timestamp();
  NEW.made_at := least(coalesce(NEW.made_at, NEW.created_at), NEW.created_at);
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_comment_version_rules BEFORE INSERT ON comment_version
  FOR EACH ROW EXECUTE FUNCTION hum_comment_version_rules();

-- A comment never stands without its post: checked when the transaction ends.
CREATE FUNCTION hum_comment_has_post() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM comment_version v
                 WHERE v.comment_id = NEW.id AND v.number = 1 AND v.kind = 'post') THEN
    RAISE EXCEPTION 'comment_post_missing';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER hum_comment_has_post AFTER INSERT ON comment
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_comment_has_post();

-- Both are in the audit trail like any record's create.
CREATE TRIGGER hum_comment_audit AFTER INSERT ON comment
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();
CREATE TRIGGER hum_comment_version_audit AFTER INSERT ON comment_version
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();

-- A comment's photos (rule 4) use the work order photo upload and limit but
-- belong to the comment: a `media` row with both its work order (the
-- comment's) and `comment_id`. Request and asset comments carry no photos
-- yet, since `media_one_owner` stays as it is.
ALTER TABLE media
  ADD COLUMN comment_id uuid REFERENCES comment (id),
  ADD CONSTRAINT media_comment_photo CHECK (
    comment_id IS NULL OR (kind = 'photo' AND work_order_id IS NOT NULL));
CREATE INDEX media_comment_idx ON media (comment_id) WHERE comment_id IS NOT NULL;

-- As 0053, with one change: a comment's photo comes only from the comment's
-- author, on the comment's work order, and attaches to Closed or Cancelled
-- work like the comment does (rule 4). `comment_id` never changes.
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

-- As 0022, with one change: Close never waits for a comment's photos
-- (Comments rule 4); they belong to the comment, not the work.
CREATE OR REPLACE FUNCTION hum_work_order_media_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status <> 'closed' AND EXISTS (
    SELECT 1 FROM media m
    WHERE m.work_order_id = NEW.id AND m.comment_id IS NULL AND m.deleted_at IS NULL
      AND m.purged_at IS NULL AND m.verified_at IS NULL AND m.missing_at IS NULL) THEN
    RAISE EXCEPTION 'work_order_media_uploading';
  END IF;
  RETURN NEW;
END;
$$;


-- A comment photo belongs to that thread and cannot become a public label image.
CREATE OR REPLACE FUNCTION hum_asset_photo_sources(target uuid)
RETURNS TABLE (kind text, id uuid, added_at timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT 'media', m.id, m.verified_at
  FROM asset a
  JOIN work_order w ON w.asset_id = a.id AND w.site_id = a.site_id
  JOIN media m ON m.work_order_id = w.id AND m.site_id = a.site_id
  WHERE a.id = target AND m.comment_id IS NULL AND m.kind = 'photo' AND m.verified_at IS NOT NULL
    AND m.purged_at IS NULL AND m.deleted_at IS NULL
  UNION ALL
  SELECT 'document_version', v.id, v.verified_at
  FROM asset a
  JOIN document d ON d.asset_id = a.id AND d.site_id = a.site_id
  JOIN document_version v ON v.document_id = d.id
  WHERE a.id = target AND v.verified_at IS NOT NULL AND v.deleted_at IS NULL
    AND d.archived_at IS NULL AND d.deleted_at IS NULL
    AND lower(v.mime_type) IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
$$;
