-- The organisation's units, picked at first run (#64, Foundation rule 12).
-- Starter asset types and label paper follow it. Existing organisations get
-- the default, US.
ALTER TABLE organisation ADD COLUMN units text NOT NULL DEFAULT 'us'
  CONSTRAINT organisation_units CHECK (units IN ('us', 'metric'));
