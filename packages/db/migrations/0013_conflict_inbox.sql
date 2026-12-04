-- Conflict Inbox (#76, Foundation rule 14). A settled conflict keeps the
-- choice, the value kept, who chose, when, and the change that carried the
-- choice; undo clears them and opens the conflict again.
ALTER TABLE sync_conflict
  ADD COLUMN resolution text CHECK (resolution IN ('device', 'server', 'corrected')),
  ADD COLUMN resolved_value jsonb,
  ADD COLUMN resolved_by text,
  ADD COLUMN resolved_at timestamptz,
  ADD COLUMN resolved_change_id text
    REFERENCES sync_change (change_id) DEFERRABLE INITIALLY DEFERRED,
  ADD CONSTRAINT sync_conflict_settled CHECK (
    (status = 'resolved') = (resolution IS NOT NULL)
    AND (resolution IS NULL) = (resolved_value IS NULL)
    AND (resolution IS NULL) = (resolved_by IS NULL)
    AND (resolution IS NULL) = (resolved_at IS NULL)
    AND (resolution IS NULL) = (resolved_change_id IS NULL));

CREATE INDEX sync_change_site_person_seq_idx
  ON sync_change (site_id, person_id, sync_seq);

CREATE FUNCTION hum_refusal_target(ch sync_change)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN ch.payload ->> 'op' = 'discard' AND ch.outcome = 'applied'
      THEN ch.payload -> 'fields' ->> 'change_id'
    WHEN ch.response ->> 'detail' IS DISTINCT FROM 'not_resendable'
      AND ch.response ->> 'reason' IS DISTINCT FROM 'not_a_member'
      THEN ch.payload ->> 'resends'
  END
$$;

-- The one projection of a conflict for a person. Its author and anyone who
-- may settle anyone's conflict at the site see both values, who made them
-- and when; everyone else gets only the marker that the field needs review.
CREATE FUNCTION hum_conflict_view(c sync_conflict, viewer text, sees_all boolean)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN sees_all OR c.client_person_id = viewer THEN
    (to_jsonb(c) - 'sync_txid') || jsonb_build_object(
      'detail', true,
      'client_name', (SELECT p.name FROM person p WHERE p.id::text = c.client_person_id),
      'client_device', (SELECT s.client FROM auth_session s
                        WHERE s.device_id = c.client_device_id
                          AND s.person_id::text = c.client_person_id
                        ORDER BY s.created_at DESC LIMIT 1),
      'client_made_at', ch.payload ->> 'made_at',
      'client_made_offline', coalesce((ch.payload ->> 'made_offline')::boolean, false),
      'client_received_at', ch.created_at,
      'resolved_name', (SELECT p.name FROM person p WHERE p.id::text = c.resolved_by),
      'resolved_device', (SELECT s.client FROM sync_change r JOIN auth_session s
                            ON s.device_id = r.device_id AND s.person_id::text = r.person_id
                          WHERE r.change_id = c.resolved_change_id
                          ORDER BY s.created_at DESC LIMIT 1),
      'server_steps', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'value', step.value, 'at', step.created_at, 'made_at', step.made_at,
                 'name', step.name, 'device', step.device) ORDER BY step.version)
        FROM (
          SELECT DISTINCT ON ((e.after_value ->> 'version')::int)
                 (e.after_value ->> 'version')::int AS version,
                 e.after_value -> c.field AS value, e.created_at, e.made_at,
                 coalesce(e.actor_name, p.name) AS name,
                 (SELECT s.client FROM auth_session s WHERE s.device_id = e.device_id
                  ORDER BY s.created_at DESC LIMIT 1) AS device
          FROM audit_entry e
          LEFT JOIN person p ON p.id::text = e.created_by
          WHERE e.table_name = c.table_name AND e.record_id = c.record_id
            AND (e.after_value ->> 'version')::int > c.base_field_version
            AND (e.after_value ->> 'version')::int <= c.server_field_version
            AND (e.after_value -> 'field_versions' ->> c.field)::int
                = (e.after_value ->> 'version')::int
          ORDER BY (e.after_value ->> 'version')::int, e.id DESC
        ) step), '[]'::jsonb))
  ELSE jsonb_build_object(
    'id', c.id, 'site_id', c.site_id, 'table_name', c.table_name,
    'record_id', c.record_id, 'field', c.field, 'status', c.status,
    'version', c.version, 'field_versions', '{}'::jsonb,
    'deleted_at', c.deleted_at, 'sync_seq', c.sync_seq, 'detail', false)
  END
  FROM (SELECT 1) AS one
  LEFT JOIN sync_change ch ON ch.change_id = c.change_id
$$;

-- A change Hum did not apply, and a discarded one, go in the trail
-- (work order rule 21). Changes to a site the person can't reach, and to
-- tables Hum doesn't sync, stay only in sync_change.
CREATE FUNCTION hum_sync_change_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.outcome = 'refused'
      AND NEW.response ->> 'reason' NOT IN ('not_a_member', 'unknown_table'))
     OR (NEW.payload ->> 'op' = 'discard' AND NEW.outcome = 'applied')
     OR (NEW.payload ? 'resends' AND NEW.outcome <> 'refused') THEN
    INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                             after_value, sync_seq, created_at, created_by)
    SELECT s.organisation_id, NEW.site_id, 'sync_change', NEW.record_id, 'create',
           jsonb_build_object(
             'change_id', NEW.change_id, 'table_name', NEW.table_name,
             'record_id', NEW.record_id, 'person_id', NEW.person_id,
             'device_id', NEW.device_id, 'op', NEW.payload ->> 'op',
             'fields', coalesce(original.payload -> 'fields', NEW.payload -> 'fields'),
             'outcome', NEW.outcome, 'resends', NEW.payload ->> 'resends',
             'original_reason', original.response ->> 'reason',
             'reason', NEW.response ->> 'reason', 'detail', NEW.response ->> 'detail'),
           NEW.sync_seq, NEW.created_at, NEW.created_by
    FROM site s
    LEFT JOIN sync_change original ON NEW.outcome = 'applied'
      AND NEW.payload ->> 'op' = 'discard'
      AND original.change_id = NEW.payload -> 'fields' ->> 'change_id'
    WHERE s.id = NEW.site_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_sync_change_audit AFTER INSERT ON sync_change
  FOR EACH ROW EXECUTE FUNCTION hum_sync_change_audit();
