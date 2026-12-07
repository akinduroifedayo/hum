-- Planner triage proposals are separate from the request and never appear
-- on the requester's link. Hum keeps the exact suggestion someone saw.
CREATE TABLE request_suggestion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  request_id uuid NOT NULL REFERENCES request (id),
  request_version integer NOT NULL CHECK (request_version > 0),
  urgency text CHECK (urgency IN ('low', 'normal', 'high', 'emergency')),
  urgency_reason text CHECK (length(urgency_reason) BETWEEN 1 AND 500),
  duplicate_work_order_id uuid REFERENCES work_order (id),
  duplicate_reason text CHECK (length(duplicate_reason) BETWEEN 1 AND 500),
  related_request_id uuid REFERENCES request (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  UNIQUE (request_id, request_version),
  CHECK ((urgency IS NULL) = (urgency_reason IS NULL)),
  CHECK ((duplicate_work_order_id IS NULL) = (duplicate_reason IS NULL)),
  CHECK (related_request_id IS NULL OR (duplicate_work_order_id IS NOT NULL AND related_request_id <> request_id))
);

CREATE INDEX request_suggestion_site_sync_idx ON request_suggestion (site_id, sync_seq);
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON request_suggestion
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON request_suggestion
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON request_suggestion
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

-- Changed only by a Planner's decided request, beside its other audit data.
ALTER TABLE request ADD COLUMN decided_suggestion_id uuid REFERENCES request_suggestion (id),
  ADD COLUMN suggestion_urgency_decision text CHECK (suggestion_urgency_decision IN ('accepted', 'edited', 'rejected')),
  ADD COLUMN suggestion_duplicate_decision text CHECK (suggestion_duplicate_decision IN ('accepted', 'edited', 'rejected'));
