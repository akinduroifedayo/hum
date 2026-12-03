-- People (#66): ending and restoring access, invite and reset links, and the
-- roles a person holds at each site (Foundation rules 1, 8 and 10).

-- Ending access keeps the person (nothing is deleted); both columns are set
-- together, by the person id of the Admin who ended it.
ALTER TABLE person
  ADD COLUMN access_ended_at timestamptz,
  ADD COLUMN access_ended_by text,
  ADD CONSTRAINT person_access_ended_together
    CHECK ((access_ended_at IS NULL) = (access_ended_by IS NULL));

-- No password until an invited person, or a restored one, uses their link.
-- One live link per person: only the SHA-256 of its token is kept, and
-- copying a new link overwrites the old one.
ALTER TABLE login
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD COLUMN link_hash text CHECK (link_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN link_kind text CHECK (link_kind IN ('invite', 'reset')),
  ADD COLUMN link_expires_at timestamptz,
  ADD CONSTRAINT login_link_together CHECK (
    (link_hash IS NULL) = (link_kind IS NULL)
    AND (link_kind IS NULL) = (link_expires_at IS NULL));
CREATE UNIQUE INDEX login_link_once ON login (link_hash) WHERE link_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    ELSE ARRAY[]::text[]
  END
$$;

ALTER TABLE auth_session
  DROP CONSTRAINT auth_session_ended_reason_check,
  ADD CONSTRAINT auth_session_ended_reason_check
    CHECK (ended_reason IN ('signed_out', 'idle', 'access_ended'));

-- The person's roles at the site; roles combine (Foundation rule 10).
ALTER TABLE site_member
  ADD COLUMN roles text[] NOT NULL DEFAULT '{}'
    CONSTRAINT site_member_roles_built_in CHECK (roles <@ ARRAY['Requester', 'Viewer',
      'Technician', 'Team lead', 'Planner', 'Storekeeper', 'Supervisor', 'Manager',
      'Admin']::text[]);
