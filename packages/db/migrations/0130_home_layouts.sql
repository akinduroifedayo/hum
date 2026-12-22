-- A person's own Home arrangement at a site (#1257), one row for web and one for
-- phones. `placements` is the saved order and sizes, null until first saved: a
-- phone without its own follows web's. `draft` is unfinished changes, null when
-- there are none. Both hold only `home_pin` ids and sizes, whatever a pin shows.
-- Private like `home_pin`, so the table stays out of SYNC_REGISTRY and out of
-- the site's audit trail lists. `version` is the revision a change is checked
-- against, so a draft and a save can't pass each other.
CREATE TABLE home_layout (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  surface text NOT NULL CHECK (surface IN ('web', 'phone')),
  placements jsonb CHECK (jsonb_typeof(placements) = 'array'),
  draft jsonb CHECK (jsonb_typeof(draft) = 'array'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT home_layout_once UNIQUE (site_id, person_id, surface)
);

CREATE FUNCTION hum_home_layout_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id, NEW.surface)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id, OLD.surface) THEN
    RAISE EXCEPTION 'home_layout_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_layout_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_home_layout_rules BEFORE INSERT OR UPDATE ON home_layout
  FOR EACH ROW EXECUTE FUNCTION hum_home_layout_rules();

SELECT hum_attach_record_table('home_layout');
