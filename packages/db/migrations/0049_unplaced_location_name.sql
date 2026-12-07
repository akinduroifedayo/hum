-- Migration 0010 created one location and moved assets with no previous
-- location into it in the same transaction. An identical user label alone
-- is never evidence of that migration.
ALTER TABLE location ADD COLUMN name_message_key text;
-- Legacy ledger snapshots retain field_versions: the stamp records a name entry
-- on the first actual rename and keeps it even after a rename back.
CREATE FUNCTION hum_legacy_unplaced_key(loc jsonb) RETURNS text
LANGUAGE sql STABLE STRICT AS $$
  SELECT CASE WHEN loc->>'name' = 'Unplaced assets' AND loc->>'created_by' = 'system:migration'
    AND loc->'field_versions' IS NOT NULL AND NOT (loc->'field_versions' ? 'name')
    -- An old phone could explicitly send the same name. Its update has no
    -- changed field and does not reveal which value the person submitted.
    AND NOT EXISTS (SELECT 1 FROM audit_entry edit WHERE edit.table_name = 'location'
      AND edit.record_id = (loc->>'id')::uuid AND edit.action = 'update'
      AND edit.created_by NOT LIKE 'system:%'
      AND (edit.after_value->>'version')::bigint <= (loc->>'version')::bigint
      AND edit.before_value->'field_versions' = edit.after_value->'field_versions')
    AND EXISTS (SELECT 1 FROM audit_entry made
      JOIN audit_entry moved ON moved.sync_txid = made.sync_txid AND moved.site_id = made.site_id
      WHERE made.table_name = 'location' AND made.record_id = (loc->>'id')::uuid
        AND made.action = 'create' AND made.created_by = 'system:migration'
        AND made.after_value->>'name' = loc->>'name'
        AND moved.table_name = 'asset' AND moved.action = 'update'
        AND moved.created_by = 'system:migration' AND moved.before_value->>'location_id' IS NULL
        AND moved.after_value->>'location_id' = loc->>'id')
    THEN 'session.records.unplacedAssets' END
$$;

ALTER TABLE location DISABLE TRIGGER hum_record_stamp;
ALTER TABLE location DISABLE TRIGGER hum_record_audit;
SELECT set_config('hum.actor','system:migration',true);
UPDATE location l SET name_message_key = 'session.records.unplacedAssets'
WHERE l.name = 'Unplaced assets' AND l.created_by = 'system:migration'
  AND hum_legacy_unplaced_key(to_jsonb(l)) IS NOT NULL;
ALTER TABLE location ENABLE TRIGGER hum_record_stamp;
ALTER TABLE location ENABLE TRIGGER hum_record_audit;

CREATE FUNCTION hum_location_renamed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.name_message_key := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_location_renamed BEFORE UPDATE OF name ON location
  FOR EACH ROW EXECUTE FUNCTION hum_location_renamed();

-- Render a location inside paths, search results and compound SQL labels.
-- Application readers bind the catalog text in their own language.
CREATE FUNCTION hum_location_name(loc location, translated text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN loc.name_message_key = 'session.records.unplacedAssets'
    THEN translated ELSE loc.name END
$$;
