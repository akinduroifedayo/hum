-- A PDF a person approved as the replacement of an imported safety text
-- stands in for it (Import rule 25; Ife, 2026-12-26, #1484). The replacement
-- is a newer version of the same document on the same PM, never a match by
-- name or type. What was approved is read from the audit trail, which can't
-- change, so one that was withdrawn, lost or damaged leaves the PM blocked:
-- neither the text before it nor another document's approval covers it.

CREATE INDEX audit_entry_document_approval_idx ON audit_entry ((after_value ->> 'document_id'))
  WHERE table_name = 'document_version' AND action = 'update'
    AND (after_value ->> 'approved_at') IS NOT NULL;

-- Each safety text the PM's own import wrote with it, as it was written.
CREATE FUNCTION hum_pm_import_originals(target uuid)
RETURNS TABLE (document_id uuid, version_id uuid, digest text)
LANGUAGE sql STABLE AS $$
  SELECT da.record_id, va.record_id, va.after_value ->> 'digest'
  FROM audit_entry made
  JOIN audit_entry da ON da.table_name = 'document' AND da.action = 'create'
    AND da.source = 'import' AND da.after_value ->> 'pm_id' = target::text
    AND da.site_id = made.site_id AND da.source_id = made.source_id
    AND da.sync_txid = made.sync_txid
    AND hum_sync_era(da.sync_seq) = hum_sync_era(made.sync_seq)
  LEFT JOIN audit_entry va ON va.table_name = 'document_version' AND va.action = 'create'
    AND va.source = 'import' AND va.after_value ->> 'document_id' = da.record_id::text
    AND va.site_id = da.site_id AND va.source_id = da.source_id
    AND va.sync_txid = da.sync_txid AND hum_sync_era(va.sync_seq) = hum_sync_era(da.sync_seq)
  WHERE made.table_name = 'pm' AND made.record_id = target AND made.action = 'create'
    AND made.source = 'import'
$$;

-- For each of those texts, the version a work order made now must carry: the
-- newest one approved, else the original. `approved` when a work order would
-- carry exactly it, `unapproved` when only a person's approval is missing,
-- else `missing`. The locks are 0191's.
CREATE OR REPLACE FUNCTION hum_pm_import_procedures(target uuid)
RETURNS TABLE (version_id uuid, digest text, state text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
BEGIN
  IF NOT EXISTS (SELECT 1 FROM hum_pm_import_originals(target)) THEN
    RETURN;
  END IF;
  PERFORM 1 FROM document d WHERE d.pm_id = target ORDER BY d.id FOR SHARE;
  RETURN QUERY
  WITH wanted AS (
    SELECT o.document_id, coalesce(a.record_id, o.version_id) AS version_id,
      CASE WHEN a.record_id IS NULL OR a.record_id = o.version_id THEN o.digest
           ELSE a.after_value ->> 'digest' END AS digest,
      CASE WHEN a.record_id IS NULL OR a.record_id = o.version_id THEN 'text/plain'
           ELSE 'application/pdf' END AS mime_type,
      a.record_id IS NOT NULL AS was_approved
    FROM hum_pm_import_originals(target) o
    LEFT JOIN LATERAL (
      SELECT e.record_id, e.after_value FROM audit_entry e
      WHERE e.table_name = 'document_version' AND e.action = 'update'
        AND (e.after_value ->> 'approved_at') IS NOT NULL
        AND e.after_value ->> 'document_id' = o.document_id::text
      ORDER BY (e.after_value ->> 'number')::int DESC LIMIT 1) a ON true
  ), kept AS (
    SELECT w.version_id, w.digest, w.was_approved, v.approved_at,
      -- What a work order made now copies (`latestVersion` in pms.ts).
      (SELECT p.snapshot -> 'instructions' @> jsonb_build_array(jsonb_build_object(
                'document_id', w.document_id, 'version_id', w.version_id))
       FROM pm_version p WHERE p.pm_id = target ORDER BY p.number DESC LIMIT 1) AS carried,
      v.id IS NOT NULL AND v.digest = w.digest AND encode(sha256(
        (SELECT string_agg(sha256(p.data), ''::bytea ORDER BY p.part_index)
         FROM document_part p WHERE p.version_id = v.id)), 'hex') = w.digest AS whole
    FROM wanted w
    LEFT JOIN document d ON d.id = w.document_id AND d.pm_id = target
      AND d.kind = 'instruction' AND d.safety
      AND d.archived_at IS NULL AND d.deleted_at IS NULL
    LEFT JOIN document_version v ON v.id = w.version_id AND v.document_id = d.id
      AND v.site_id = d.site_id AND v.mime_type = w.mime_type
      AND v.verified_at IS NOT NULL AND v.deleted_at IS NULL
  )
  SELECT k.version_id, k.digest,
    CASE WHEN k.whole IS NOT TRUE THEN 'missing'
         WHEN k.approved_at IS NOT NULL AND k.carried THEN 'approved'
         WHEN k.approved_at IS NULL AND NOT k.was_approved THEN 'unapproved'
         ELSE 'missing' END
  FROM kept k;
END;
$$;

-- A replacement takes effect with its approval, so the PM is off by then, in
-- the same transaction, and a person switches it on again. It runs after
-- `hum_a_document_version_rules`, which locks the document: a switch-on or a
-- work order under way has ended, and a later one waits and sees it.
CREATE FUNCTION hum_document_version_replaces() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM document d JOIN pm p ON p.id = d.pm_id
    JOIN hum_pm_import_originals(p.id) o ON o.document_id = d.id
    WHERE d.id = NEW.document_id AND o.version_id IS DISTINCT FROM NEW.id
      AND NOT p.switched_off AND p.deleted_at IS NULL
      AND (p.schedule ->> 'ended')::boolean IS NOT TRUE) THEN
    RAISE EXCEPTION 'pm_on_at_replacement';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_document_version_replaces BEFORE UPDATE OF approved_at ON document_version
  FOR EACH ROW WHEN (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL)
  EXECUTE FUNCTION hum_document_version_replaces();

-- 0191's check, and a PM that is off makes no work order: the replacement
-- that switched it off may have been approved while this one was being made.
CREATE OR REPLACE FUNCTION hum_work_order_pm_procedures() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM hum_pm_import_procedures(NEW.pm_id) p
    WHERE p.state <> 'approved' OR NOT EXISTS (
      SELECT 1 FROM document d JOIN document_version v ON v.id = d.issued_version_id
      WHERE d.work_order_id = NEW.id AND d.archived_at IS NULL
        AND v.copied_from_id = p.version_id AND v.digest = p.digest)) THEN
    RAISE EXCEPTION 'pm_procedures_unapproved';
  END IF;
  IF TG_OP = 'INSERT'
     AND EXISTS (SELECT 1 FROM pm p WHERE p.id = NEW.pm_id AND p.switched_off)
     AND EXISTS (SELECT 1 FROM hum_pm_import_originals(NEW.pm_id)) THEN
    RAISE EXCEPTION 'pm_switched_off';
  END IF;
  RETURN NULL;
END;
$$;
