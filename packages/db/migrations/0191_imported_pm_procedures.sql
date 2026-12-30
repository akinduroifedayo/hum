-- An imported PM is switched on, and makes work orders, only with every
-- safety procedure its import brought in: approved, unaltered and still the
-- version the PM carries (#1484; Import rules 5 and 25). What the import
-- brought in is read from the audit trail, which can't change, so a lost
-- procedure counts as missing, not as never there.

CREATE INDEX audit_entry_import_document_idx ON audit_entry ((after_value ->> 'pm_id'))
  WHERE table_name = 'document' AND action = 'create' AND source = 'import';
CREATE INDEX audit_entry_import_document_version_idx ON audit_entry ((after_value ->> 'document_id'))
  WHERE table_name = 'document_version' AND action = 'create' AND source = 'import';

-- Each procedure the PM's own import wrote with it, by the ids and digest it
-- was written under: `approved` when a work order made now would carry
-- exactly it, `unapproved` when only a person's approval is missing, else
-- `missing`. It locks the PM's documents, so an approval, a new version or an
-- archive under way ends first, and a later one waits for the caller.
CREATE FUNCTION hum_pm_import_procedures(target uuid)
RETURNS TABLE (version_id uuid, digest text, state text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  made audit_entry%ROWTYPE;
BEGIN
  SELECT * INTO made FROM audit_entry a
  WHERE a.table_name = 'pm' AND a.record_id = target AND a.action = 'create'
    AND a.source = 'import';
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM 1 FROM document d WHERE d.pm_id = target ORDER BY d.id FOR SHARE;
  RETURN QUERY
  WITH original AS (
    SELECT da.record_id AS document_id, va.record_id AS version_id,
           va.after_value ->> 'digest' AS digest
    FROM audit_entry da
    LEFT JOIN audit_entry va ON va.table_name = 'document_version' AND va.action = 'create'
      AND va.source = 'import' AND va.after_value ->> 'document_id' = da.record_id::text
      AND va.site_id = da.site_id AND va.source_id = da.source_id
      AND va.sync_txid = da.sync_txid AND hum_sync_era(va.sync_seq) = hum_sync_era(da.sync_seq)
    WHERE da.table_name = 'document' AND da.action = 'create' AND da.source = 'import'
      AND da.after_value ->> 'pm_id' = target::text
      AND da.site_id = made.site_id AND da.source_id = made.source_id
      AND da.sync_txid = made.sync_txid
      AND hum_sync_era(da.sync_seq) = hum_sync_era(made.sync_seq)
  ), kept AS (
    SELECT o.version_id, o.digest, v.approved_at,
      -- What a work order made now copies (`latestVersion` in pms.ts).
      (SELECT p.snapshot -> 'instructions' @> jsonb_build_array(jsonb_build_object(
                'document_id', o.document_id, 'version_id', o.version_id))
       FROM pm_version p WHERE p.pm_id = target ORDER BY p.number DESC LIMIT 1) AS carried,
      EXISTS (SELECT 1 FROM document_version n WHERE n.document_id = d.id
              AND n.number > v.number AND n.approved_at IS NOT NULL) AS replaced,
      v.id IS NOT NULL AND v.digest = o.digest AND encode(sha256(
        (SELECT string_agg(sha256(p.data), ''::bytea ORDER BY p.part_index)
         FROM document_part p WHERE p.version_id = v.id)), 'hex') = o.digest AS whole
    FROM original o
    LEFT JOIN document d ON d.id = o.document_id AND d.pm_id = target
      AND d.site_id = made.site_id AND d.kind = 'instruction' AND d.safety
      AND d.archived_at IS NULL AND d.deleted_at IS NULL
    LEFT JOIN document_version v ON v.id = o.version_id AND v.document_id = d.id
      AND v.mime_type = 'text/plain' AND v.verified_at IS NOT NULL AND v.deleted_at IS NULL
  )
  SELECT k.version_id, k.digest,
    CASE WHEN k.whole IS NOT TRUE THEN 'missing'
         WHEN k.approved_at IS NOT NULL AND k.carried THEN 'approved'
         WHEN k.approved_at IS NULL AND NOT k.replaced THEN 'unapproved'
         ELSE 'missing' END
  FROM kept k;
END;
$$;

CREATE FUNCTION hum_pm_procedures_approved() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM hum_pm_import_procedures(NEW.id) p WHERE p.state <> 'approved') THEN
    RAISE EXCEPTION 'pm_procedures_unapproved';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_c_pm_procedures_approved BEFORE UPDATE ON pm
  FOR EACH ROW WHEN (OLD.switched_off AND NOT NEW.switched_off)
  EXECUTE FUNCTION hum_pm_procedures_approved();

-- The work order's own copies are written after it, so this waits for the
-- commit. A work order already issued is checked again only when a newer PM
-- version is put on it.
CREATE FUNCTION hum_work_order_pm_procedures() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM hum_pm_import_procedures(NEW.pm_id) p
    WHERE p.state <> 'approved' OR NOT EXISTS (
      SELECT 1 FROM document d JOIN document_version v ON v.id = d.issued_version_id
      WHERE d.work_order_id = NEW.id AND d.archived_at IS NULL
        AND v.copied_from_id = p.version_id AND v.digest = p.digest)) THEN
    RAISE EXCEPTION 'pm_procedures_unapproved';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER hum_work_order_pm_procedures
  AFTER INSERT OR UPDATE OF pm_version_id ON work_order
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.pm_id IS NOT NULL)
  EXECUTE FUNCTION hum_work_order_pm_procedures();
