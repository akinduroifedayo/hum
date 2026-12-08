-- Notification settings (#413, Notifications rules 4 and 5).
--
-- A site's defaults are one row, set by its Admin: for each event, push
-- and email on or off. An event the row doesn't name follows rule 3 (push
-- where it says push, email off). A person's own row holds the choices they
-- made, event by event, so changing a default doesn't touch anyone who
-- already chose; an event they haven't chosen follows the site's default.
-- Their row also holds their own quiet hours (in the time zone they set
-- them in) and their opt-in to Priority 1 and on-the-spot Safety at any
-- hour. Both are ordinary record tables: every change is audited.
--
-- notification.push_held_at marks a notification whose push waited because
-- the person was off shift or in their own quiet hours (rule 5: held pushes
-- wait in the inbox). It belongs to the notifications class, like the row.

CREATE FUNCTION hum_notification_channels_ok(value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_typeof(value) = 'object'
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_each(value) e
      WHERE jsonb_typeof(e.value) <> 'object'
         OR e.value = '{}'::jsonb
         OR EXISTS (SELECT 1 FROM jsonb_each(e.value) c
                    WHERE c.key NOT IN ('push', 'email')
                       OR jsonb_typeof(c.value) <> 'boolean'))
$$;

CREATE TABLE site_notification_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- {"<event>": {"push": bool, "email": bool}}; the server names only
  -- events a person can choose for.
  defaults jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (hum_notification_channels_ok(defaults)),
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
CREATE UNIQUE INDEX site_notification_setting_once ON site_notification_setting (site_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_notification_setting_site_sync_idx
  ON site_notification_setting (site_id, sync_seq);

CREATE TABLE person_notification_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  person_id uuid NOT NULL REFERENCES person (id),
  -- {"<event>": {"push"?: bool, "email"?: bool}}: only what they chose.
  choices jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (hum_notification_channels_ok(choices)),
  -- Their own quiet hours, `HH:MM` to `HH:MM`, past midnight when the end
  -- is earlier, in the IANA time zone they set them in. All three or none.
  quiet_from text CHECK (quiet_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_to text CHECK (quiet_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_time_zone text CHECK (char_length(quiet_time_zone) BETWEEN 1 AND 64),
  any_hour_urgent boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CHECK ((quiet_from IS NULL) = (quiet_to IS NULL)
     AND (quiet_from IS NULL) = (quiet_time_zone IS NULL)),
  CHECK (quiet_from IS DISTINCT FROM quiet_to OR quiet_from IS NULL)
);
CREATE UNIQUE INDEX person_notification_setting_once
  ON person_notification_setting (person_id) WHERE deleted_at IS NULL;
CREATE INDEX person_notification_setting_organisation_sync_idx
  ON person_notification_setting (organisation_id, sync_seq);

-- The row stays with its person, in their organisation, and its time zone
-- is one Postgres knows.
CREATE FUNCTION hum_person_notification_setting_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.person_id IS DISTINCT FROM OLD.person_id
                           OR NEW.organisation_id IS DISTINCT FROM OLD.organisation_id) THEN
    RAISE EXCEPTION 'notification_setting_person_kept';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM person p
                 WHERE p.id = NEW.person_id AND p.organisation_id = NEW.organisation_id) THEN
    RAISE EXCEPTION 'notification_setting_wrong_organisation';
  END IF;
  IF NEW.quiet_time_zone IS NOT NULL AND NOT hum_is_time_zone(NEW.quiet_time_zone) THEN
    RAISE EXCEPTION 'notification_setting_time_zone';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER person_notification_setting_rules
  BEFORE INSERT OR UPDATE ON person_notification_setting
  FOR EACH ROW EXECUTE FUNCTION hum_person_notification_setting_rules();

ALTER TABLE notification ADD COLUMN push_held_at timestamptz;
CREATE INDEX notification_push_held
  ON notification (person_id) WHERE push_held_at IS NOT NULL AND read_at IS NULL;

SELECT hum_attach_record_table('site_notification_setting');
SELECT hum_attach_record_table('person_notification_setting');
