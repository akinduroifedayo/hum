-- The push relay's own database (#414). Hum Cloud runs the relay apart from
-- every Hum install, so this is not a Hum record table: no site, no sync, no
-- audit. One row per install that asked for a relay key. The key itself is
-- shown once and never stored; only its SHA-256 is kept. Revoking stamps
-- revoked_at and is final.
CREATE TABLE relay_install (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash text NOT NULL UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
