ALTER TABLE asset ADD COLUMN main_photo jsonb CONSTRAINT asset_main_photo_shape CHECK (
  main_photo IS NULL OR (
    jsonb_typeof(main_photo) = 'object'
    AND main_photo - 'kind' - 'id' = '{}'::jsonb
    AND coalesce(main_photo ->> 'kind', '') IN ('media', 'document_version')
    AND coalesce(main_photo ->> 'id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  )
);

CREATE FUNCTION hum_asset_photo_sources(target uuid)
RETURNS TABLE (kind text, id uuid, added_at timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT 'media', m.id, m.verified_at
  FROM asset a
  JOIN work_order w ON w.asset_id = a.id AND w.site_id = a.site_id
  JOIN media m ON m.work_order_id = w.id AND m.site_id = a.site_id
  WHERE a.id = target AND m.kind = 'photo' AND m.verified_at IS NOT NULL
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

CREATE FUNCTION hum_asset_main_photo() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  source text := coalesce(nullif(current_setting('hum.source', true), ''), 'person');
  actor text;
  photo uuid;
BEGIN
  IF NEW.main_photo IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.main_photo IS NOT DISTINCT FROM OLD.main_photo) THEN
    RETURN NEW;
  END IF;
  IF jsonb_typeof(NEW.main_photo) <> 'object'
     OR coalesce(NEW.main_photo ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NEW;
  END IF;
  photo := (NEW.main_photo ->> 'id')::uuid;
  NEW.main_photo := NEW.main_photo || jsonb_build_object('id', photo::text);
  IF TG_OP = 'UPDATE' AND NEW.main_photo IS NOT DISTINCT FROM OLD.main_photo THEN
    RETURN NEW;
  END IF;

  actor := hum_current_actor();
  IF source <> 'person'
     OR actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR NOT EXISTS (SELECT 1 FROM person p WHERE p.id = actor::uuid) THEN
    RAISE EXCEPTION 'asset_photo_needs_person';
  END IF;
  IF NEW.state = 'retired' THEN
    RAISE EXCEPTION 'asset_retired';
  END IF;

  IF NEW.main_photo ->> 'kind' = 'media' THEN
    PERFORM 1 FROM media m WHERE m.id = photo FOR SHARE NOWAIT;
  ELSIF NEW.main_photo ->> 'kind' = 'document_version' THEN
    PERFORM 1 FROM document d JOIN document_version v ON v.document_id = d.id
      WHERE v.id = photo FOR SHARE OF d NOWAIT;
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM hum_asset_photo_sources(NEW.id) s
       WHERE s.kind = NEW.main_photo ->> 'kind' AND s.id = photo) THEN
    RAISE EXCEPTION 'asset_photo_unavailable';
  END IF;
  RETURN NEW;
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'asset_photo_unavailable';
END;
$$;

CREATE TRIGGER hum_b_asset_main_photo BEFORE INSERT OR UPDATE ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_asset_main_photo();

CREATE FUNCTION hum_media_main_photo_gone() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE asset a SET main_photo = NULL
  FROM work_order w
  WHERE w.id = NEW.work_order_id AND a.id = w.asset_id
    AND a.main_photo = jsonb_build_object('kind', 'media', 'id', NEW.id::text);
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_media_main_photo_gone AFTER UPDATE OF purged_at, deleted_at ON media
  FOR EACH ROW
  WHEN (OLD.purged_at IS NULL AND OLD.deleted_at IS NULL
        AND (NEW.purged_at IS NOT NULL OR NEW.deleted_at IS NOT NULL))
  EXECUTE FUNCTION hum_media_main_photo_gone();

CREATE FUNCTION hum_document_main_photo_gone() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE asset a SET main_photo = NULL
  WHERE a.id = NEW.asset_id
    AND a.main_photo ->> 'kind' = 'document_version'
    AND (a.main_photo ->> 'id')::uuid IN (
      SELECT v.id FROM document_version v WHERE v.document_id = NEW.id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_document_main_photo_gone AFTER UPDATE OF archived_at, deleted_at ON document
  FOR EACH ROW
  WHEN (NEW.asset_id IS NOT NULL AND OLD.archived_at IS NULL AND OLD.deleted_at IS NULL
        AND (NEW.archived_at IS NOT NULL OR NEW.deleted_at IS NOT NULL))
  EXECUTE FUNCTION hum_document_main_photo_gone();
