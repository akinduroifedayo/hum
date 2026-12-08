-- Push from a self-hosted Hum through the relay (#414, Notifications rules
-- 10 and 11).
--
-- organisation.push_from_server is the Admin's choice for the whole server:
-- `fetch` (the phone fetches the text from this server, the default),
-- `sealed` (the text travels encrypted to a key only that phone holds) or
-- `off`. It is a setting, so the record trigger audits a change to it.
--
-- push_device and push_wake join the notifications class: no record stamps,
-- no audit triggers. A push_device is one signed-in phone's push token; it
-- stops with its session, and the server login never deletes it. A push_wake
-- is one push handed to the relay: its random id is all the relay sees of
-- the notification, and the phone trades it for the text on its own session.
-- Wakes go with their notification after 90 days (ON DELETE CASCADE from
-- hum_prune_notifications()).

ALTER TABLE organisation
  ADD COLUMN push_from_server text NOT NULL DEFAULT 'fetch'
  CHECK (push_from_server IN ('fetch', 'sealed', 'off'));

CREATE TABLE push_device (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation(id),
  person_id uuid NOT NULL REFERENCES person(id),
  auth_session_id uuid NOT NULL UNIQUE REFERENCES auth_session(id),
  platform text NOT NULL CHECK (platform IN ('ios', 'android')),
  token text NOT NULL
    CHECK (char_length(token) BETWEEN 16 AND 1024 AND token ~ '^[A-Za-z0-9_.:-]+$'),
  -- A P-256 public key (uncompressed, base64url) for sealed text.
  sealed_key text CHECK (sealed_key ~ '^[A-Za-z0-9_-]{87}$'),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_device_person ON push_device (person_id) WHERE ended_at IS NULL;

CREATE TABLE push_wake (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES notification(id) ON DELETE CASCADE,
  push_device_id uuid NOT NULL REFERENCES push_device(id),
  person_id uuid NOT NULL REFERENCES person(id),
  sealed boolean NOT NULL,
  outcome text CHECK (outcome IN ('sent', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  fetched_at timestamptz
);
CREATE INDEX push_wake_notification ON push_wake (notification_id);
