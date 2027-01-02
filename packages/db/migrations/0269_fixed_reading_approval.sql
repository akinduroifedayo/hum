ALTER TABLE agent_key ADD COLUMN fixed_reading_only boolean NOT NULL DEFAULT false;

CREATE TABLE fixed_reading_approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  agent_id uuid NOT NULL REFERENCES agent (id),
  key_id uuid NOT NULL UNIQUE,
  meter_id uuid NOT NULL REFERENCES meter (id),
  meter_version integer NOT NULL,
  agent_version integer NOT NULL,
  person_version integer NOT NULL,
  site_member_id uuid,
  site_member_version integer,
  source_revision text NOT NULL,
  mapping_revision text NOT NULL,
  public_key text NOT NULL CHECK (public_key ~ '^[A-Za-z0-9_-]{59}$'),
  minimum double precision NOT NULL,
  maximum double precision NOT NULL,
  revoked_at timestamptz,
  revoked_by text,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CHECK (minimum <= maximum),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE UNIQUE INDEX fixed_reading_approval_active
  ON fixed_reading_approval (agent_id, site_id) WHERE revoked_at IS NULL;
SELECT hum_attach_record_table('fixed_reading_approval');

CREATE TABLE fixed_reading_event (
  agent_id uuid NOT NULL REFERENCES agent (id),
  event_id uuid NOT NULL,
  approval_id uuid NOT NULL REFERENCES fixed_reading_approval (id),
  reading_id uuid NOT NULL UNIQUE,
  signature text NOT NULL,
  flag text,
  PRIMARY KEY (agent_id, event_id)
);

CREATE FUNCTION hum_fixed_reading_approval_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF hum_is_agent(hum_current_actor()) THEN
    RAISE EXCEPTION 'fixed_reading_approval_by_person';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    (NEW.site_id, NEW.agent_id, NEW.key_id, NEW.meter_id, NEW.meter_version,
     NEW.agent_version, NEW.person_version, NEW.site_member_id, NEW.site_member_version,
     NEW.source_revision, NEW.mapping_revision, NEW.public_key,
     NEW.minimum, NEW.maximum, NEW.deleted_at)
      IS DISTINCT FROM
    (OLD.site_id, OLD.agent_id, OLD.key_id, OLD.meter_id, OLD.meter_version,
     OLD.agent_version, OLD.person_version, OLD.site_member_id, OLD.site_member_version,
     OLD.source_revision, OLD.mapping_revision, OLD.public_key,
     OLD.minimum, OLD.maximum, OLD.deleted_at)
    OR (OLD.revoked_at IS NOT NULL AND
        (NEW.revoked_at, NEW.revoked_by) IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_by))
  ) THEN
    RAISE EXCEPTION 'fixed_reading_approval_is_immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_fixed_reading_approval_rules
  BEFORE INSERT OR UPDATE ON fixed_reading_approval
  FOR EACH ROW EXECUTE FUNCTION hum_fixed_reading_approval_rules();
