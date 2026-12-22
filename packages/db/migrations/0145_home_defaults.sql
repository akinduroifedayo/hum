-- Home layouts an Admin publishes at a site (#1282). `crew_id` makes one a
-- team's default, `role` a role's, neither the whole site's. `widgets` holds
-- each section's kind, name, size and settings: never a `home_pin` or saved view
-- id, and never records or values, so it tells a reader nothing of its author's
-- Home. `version` is the revision a change or a choice is checked against.
CREATE TABLE home_default (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  crew_id uuid REFERENCES site_crew (id),
  role text,
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  summary text NOT NULL
    CHECK (summary = btrim(summary) AND char_length(summary) BETWEEN 1 AND 200),
  widgets jsonb NOT NULL CHECK (jsonb_typeof(widgets) = 'array'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT home_default_one_audience CHECK (num_nonnulls(crew_id, role) <= 1)
);
CREATE INDEX home_default_by_site ON home_default (site_id)
  WHERE deleted_at IS NULL;

CREATE FUNCTION hum_home_default_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.crew_id, NEW.role)
       IS DISTINCT FROM (OLD.site_id, OLD.crew_id, OLD.role) THEN
      RAISE EXCEPTION 'home_default_audience_kept';
    END IF;
  ELSIF NEW.crew_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM site_crew c
    WHERE c.id = NEW.crew_id AND c.site_id = NEW.site_id
  ) THEN
    RAISE EXCEPTION 'home_default_crew_not_at_site';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_home_default_rules BEFORE INSERT OR UPDATE ON home_default
  FOR EACH ROW EXECUTE FUNCTION hum_home_default_rules();

SELECT hum_attach_record_table('home_default');

-- The starting layout a person picked at a site: a published default, or their
-- own Home when `home_default_id` is null. No row means they haven't picked.
-- It only points: `home_pin` and `home_layout` stay as the person left them.
-- Private like `home_layout`, so it stays out of SYNC_REGISTRY and out of the
-- site's audit trail lists.
CREATE TABLE home_start_choice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  home_default_id uuid REFERENCES home_default (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT home_start_choice_once UNIQUE (site_id, person_id)
);

CREATE FUNCTION hum_home_start_choice_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'home_start_choice_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_start_choice_not_owner';
  END IF;
  IF NEW.home_default_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM home_default d
    WHERE d.id = NEW.home_default_id AND d.site_id = NEW.site_id
  ) THEN
    RAISE EXCEPTION 'home_start_choice_not_at_site';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_home_start_choice_rules
  BEFORE INSERT OR UPDATE ON home_start_choice
  FOR EACH ROW EXECUTE FUNCTION hum_home_start_choice_rules();

SELECT hum_attach_record_table('home_start_choice');
