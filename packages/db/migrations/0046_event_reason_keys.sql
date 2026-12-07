-- Keep the original wording for older readers and application rollback. Do
-- not touch sync_txid: Activity uses it to join each event to its audit row.
ALTER TABLE work_order_event ADD COLUMN reason_message_key text;

CREATE FUNCTION hum_event_reason_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.reason_message_key := CASE
    WHEN NEW.kind = 'closed' AND hum_current_actor() = 'system:auto-close'
      THEN 'session.records.automaticClose'
    WHEN NEW.kind = 'reopened' AND current_setting('hum.late_reopen', true) = 'true'
      THEN 'session.review.LATE_ENTRY_REOPEN_REASON'
    END;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_event_reason_key BEFORE INSERT ON work_order_event
  FOR EACH ROW EXECUTE FUNCTION hum_event_reason_key();

-- ALTER holds an exclusive lock until the migration commits. Only metadata
-- changes, with the normal add-only guard restored before releasing the lock.
ALTER TABLE work_order_event DISABLE TRIGGER hum_add_only_no_change;
UPDATE work_order_event SET reason_message_key = 'session.records.automaticClose'
WHERE kind = 'closed' AND created_by = 'system:auto-close' AND reason = 'Closed automatically';

-- A review accept, by this reviewer, attached to this status change in the
-- same transaction. A manual reopen with those same words has no such receipt.
CREATE FUNCTION hum_legacy_late_reopen(e work_order_event) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT e.kind = 'reopened' AND e.reason = 'Late offline entry' AND EXISTS (
  SELECT 1 FROM audit_entry a
  JOIN sync_change ch ON ch.change_id = a.change_id AND ch.device_id = a.device_id
  JOIN sync_conflict c ON c.id = ch.record_id AND c.route = 'review_queue'
  WHERE a.table_name = 'work_order' AND a.record_id = e.work_order_id
    AND a.sync_txid = e.sync_txid AND a.site_id = e.site_id
    AND a.created_by = e.created_by AND ch.person_id = e.created_by
    AND a.before_value->>'status' = 'closed' AND a.after_value->>'status' = e.to_status
    AND ch.table_name = 'sync_conflict' AND ch.site_id = e.site_id
    AND ch.payload->>'op' = 'command' AND ch.payload#>>'{fields,kind}' = 'accept'
    AND ch.outcome = 'applied')
$$;
UPDATE work_order_event e SET reason_message_key = 'session.review.LATE_ENTRY_REOPEN_REASON'
WHERE hum_legacy_late_reopen(e);
ALTER TABLE work_order_event ENABLE TRIGGER hum_add_only_no_change;
