ALTER TABLE sync_change
  DROP CONSTRAINT sync_change_outcome_check,
  ADD CONSTRAINT sync_change_outcome_check
    CHECK (outcome IN ('applied', 'merged', 'conflict', 'refused', 'late'));

ALTER TABLE person
  ADD COLUMN access_generation integer NOT NULL DEFAULT 0
    CHECK (access_generation >= 0);

ALTER TABLE sync_conflict
  ALTER COLUMN field DROP NOT NULL,
  ALTER COLUMN base_value DROP NOT NULL,
  ALTER COLUMN server_value DROP NOT NULL,
  ALTER COLUMN client_value DROP NOT NULL,
  ALTER COLUMN base_field_version DROP NOT NULL,
  ALTER COLUMN server_field_version DROP NOT NULL,
  ALTER COLUMN server_updated_by DROP NOT NULL,
  DROP CONSTRAINT sync_conflict_route_check,
  ADD CONSTRAINT sync_conflict_route_check
    CHECK (route IN ('conflict_inbox', 'review_queue')),
  DROP CONSTRAINT sync_conflict_resolution_check,
  ADD COLUMN late_reason text CHECK (late_reason IN ('retired', 'access_ended')),
  ADD COLUMN late_at timestamptz,
  ADD COLUMN late_was jsonb,
  ADD COLUMN reject_reason text
    CHECK (length(reject_reason) BETWEEN 1 AND 500 AND btrim(reject_reason) <> ''),
  ADD CONSTRAINT sync_conflict_route_shape CHECK (
    CASE route
      WHEN 'conflict_inbox' THEN
        field IS NOT NULL AND base_value IS NOT NULL AND server_value IS NOT NULL
        AND client_value IS NOT NULL AND base_field_version IS NOT NULL
        AND server_field_version IS NOT NULL AND server_updated_by IS NOT NULL
        AND late_reason IS NULL AND late_at IS NULL AND late_was IS NULL
        AND reject_reason IS NULL
        AND (resolution IS NULL OR resolution IN ('device', 'server', 'corrected'))
      ELSE
        field IS NULL AND base_value IS NULL AND server_value IS NULL
        AND client_value IS NULL AND base_field_version IS NULL
        AND server_field_version IS NULL AND server_updated_by IS NULL
        AND late_reason IS NOT NULL AND late_at IS NOT NULL
        AND undo_until IS NULL AND undo_held_until IS NULL
        AND (resolution IS NULL OR resolution IN ('accepted', 'noted', 'rejected'))
        AND coalesce(resolution = 'rejected', false) = (reject_reason IS NOT NULL)
    END);

CREATE UNIQUE INDEX sync_conflict_review_once ON sync_conflict (change_id)
  WHERE route = 'review_queue';

CREATE OR REPLACE FUNCTION hum_conflict_view(c sync_conflict, viewer text, sees_all boolean)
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
          WHERE c.route = 'conflict_inbox'
            AND e.table_name = c.table_name AND e.record_id = c.record_id
            AND (e.after_value ->> 'version')::int > c.base_field_version
            AND (e.after_value ->> 'version')::int <= c.server_field_version
            AND (e.after_value -> 'field_versions' ->> c.field)::int
                = (e.after_value ->> 'version')::int
          ORDER BY (e.after_value ->> 'version')::int, e.id DESC
        ) step), '[]'::jsonb))
    || CASE WHEN c.route = 'review_queue' THEN jsonb_build_object(
         'entry_op', ch.payload ->> 'op',
         'entry_fields', ch.payload -> 'fields')
       ELSE '{}'::jsonb END
  ELSE jsonb_build_object(
    'id', c.id, 'site_id', c.site_id, 'table_name', c.table_name,
    'record_id', c.record_id, 'field', c.field, 'status', c.status,
    'route', c.route,
    'version', c.version, 'field_versions', '{}'::jsonb,
    'deleted_at', c.deleted_at, 'sync_seq', c.sync_seq, 'detail', false)
  END
  FROM (SELECT 1) AS one
  LEFT JOIN sync_change ch ON ch.change_id = c.change_id
$$;
