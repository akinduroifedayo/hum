-- Labour cost in the audit trail (#416, Labour and other cost rule 7):
-- every rate an Admin sets and every category a Supervisor corrects writes
-- an entry. Both tables are add-only, so their entries are creates; a
-- correction's before value is the row it replaces, so the trail shows the
-- category it was. Opening labour cost and changing categories already write
-- entries through site_labour_setting's record triggers.

CREATE FUNCTION hum_labour_add_only_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  replaced jsonb;
BEGIN
  IF TG_TABLE_NAME = 'work_order_time_cost' THEN
    SELECT to_jsonb(r) INTO replaced FROM work_order_time_cost r WHERE r.id = NEW.replaces_id;
  END IF;
  INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                           before_value, after_value, sync_seq, created_at, created_by)
  SELECT s.organisation_id, NEW.site_id, TG_TABLE_NAME, NEW.id, 'create', replaced,
         to_jsonb(NEW), NEW.sync_seq, NEW.created_at, NEW.created_by
  FROM site s WHERE s.id = NEW.site_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_labour_rate_audit AFTER INSERT ON labour_rate
  FOR EACH ROW EXECUTE FUNCTION hum_labour_add_only_audit();
-- A recorded row is the time entry's own cost, already in the trail as the entry.
CREATE TRIGGER hum_work_order_time_cost_audit AFTER INSERT ON work_order_time_cost
  FOR EACH ROW WHEN (NEW.kind = 'corrected')
  EXECUTE FUNCTION hum_labour_add_only_audit();
