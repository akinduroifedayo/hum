-- A person's own named Backlog views at a site (#1255): settings only, never
-- work orders. Private, so the table stays out of SYNC_REGISTRY and out of the
-- tables the site's audit trail lists. The id stays the same across changes,
-- and `version` is the revision a save is checked against.
CREATE TABLE backlog_view (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX backlog_view_name_once
  ON backlog_view (site_id, person_id, lower(name)) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_backlog_view_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'backlog_view_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'backlog_view_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_backlog_view_rules BEFORE INSERT OR UPDATE ON backlog_view
  FOR EACH ROW EXECUTE FUNCTION hum_backlog_view_rules();

SELECT hum_attach_record_table('backlog_view');
