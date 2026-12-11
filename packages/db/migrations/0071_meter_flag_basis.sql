-- #842: what a flag was checked against, kept with the flag when it's raised,
-- so its explanation doesn't follow a later multiple edit or confirmation.
-- `flag_rate` is the use per day against the comparison point; a lower flag
-- has none. Flags raised before this column read the meter's multiple.
ALTER TABLE meter_reading
  ADD COLUMN flag_multiple double precision CHECK (flag_multiple > 0 AND flag_multiple < 'Infinity'),
  ADD COLUMN flag_rate double precision CHECK (flag_rate > '-Infinity' AND flag_rate < 'Infinity'),
  ADD CHECK (flag IS NOT NULL OR (flag_multiple IS NULL AND flag_rate IS NULL));
ALTER TABLE meter_decision
  ADD COLUMN flag_multiple double precision CHECK (flag_multiple > 0 AND flag_multiple < 'Infinity'),
  ADD COLUMN flag_rate double precision CHECK (flag_rate > '-Infinity' AND flag_rate < 'Infinity'),
  ADD CHECK (flag IS NOT NULL OR (flag_multiple IS NULL AND flag_rate IS NULL));
