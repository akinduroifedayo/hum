-- A person's own named Home layouts at a site (#1280). A name owns up to one
-- `home_layout` row for web and one for phones; a row with no name is the
-- original Home, so every layout saved before this stays as it was. Private
-- like `home_layout`, so both tables stay out of SYNC_REGISTRY and out of the
-- site's audit trail lists.
CREATE TABLE home_layout_name (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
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
CREATE UNIQUE INDEX home_layout_name_once
  ON home_layout_name (site_id, person_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE FUNCTION hum_home_layout_name_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'home_layout_name_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_layout_name_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_home_layout_name_rules
  BEFORE INSERT OR UPDATE ON home_layout_name
  FOR EACH ROW EXECUTE FUNCTION hum_home_layout_name_rules();

SELECT hum_attach_record_table('home_layout_name');

-- The layout a fresh session opens with. No row, no name or a removed name is
-- the original Home. Only the person's own choice changes it.
CREATE TABLE home_starting_layout (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name_id uuid REFERENCES home_layout_name (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT home_starting_layout_once UNIQUE (site_id, person_id)
);

CREATE FUNCTION hum_home_starting_layout_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'home_starting_layout_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_starting_layout_not_owner';
  END IF;
  IF NEW.name_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM home_layout_name n
    WHERE n.id = NEW.name_id
      AND n.site_id = NEW.site_id AND n.person_id = NEW.person_id
  ) THEN
    RAISE EXCEPTION 'home_layout_name_not_owned';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_home_starting_layout_rules
  BEFORE INSERT OR UPDATE ON home_starting_layout
  FOR EACH ROW EXECUTE FUNCTION hum_home_starting_layout_rules();

SELECT hum_attach_record_table('home_starting_layout');

-- `design` is the look and grouping saved with `placements`, and
-- `draft_design` the one in the draft. Null is the plain Home.
ALTER TABLE home_layout
  ADD COLUMN name_id uuid REFERENCES home_layout_name (id),
  ADD COLUMN design jsonb CHECK (jsonb_typeof(design) = 'object'),
  ADD COLUMN draft_design jsonb CHECK (jsonb_typeof(draft_design) = 'object'),
  ADD CONSTRAINT home_layout_draft_whole
    CHECK (draft_design IS NULL OR draft IS NOT NULL),
  DROP CONSTRAINT home_layout_once;
ALTER TABLE home_layout
  ADD CONSTRAINT home_layout_once
    UNIQUE NULLS NOT DISTINCT (site_id, person_id, name_id, surface);

CREATE OR REPLACE FUNCTION hum_home_layout_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id, NEW.name_id, NEW.surface)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id, OLD.name_id, OLD.surface) THEN
    RAISE EXCEPTION 'home_layout_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_layout_not_owner';
  END IF;
  IF NEW.name_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM home_layout_name n
    WHERE n.id = NEW.name_id
      AND n.site_id = NEW.site_id AND n.person_id = NEW.person_id
  ) THEN
    RAISE EXCEPTION 'home_layout_name_not_owned';
  END IF;
  RETURN NEW;
END;
$$;
