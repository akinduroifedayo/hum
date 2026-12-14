-- A site's PM compliance target (#523; Metric target rules 1, 2, 6 and 9):
-- at least this whole percent, set by an Admin, or none set.
ALTER TABLE site ADD COLUMN pm_compliance_target integer
  CHECK (pm_compliance_target BETWEEN 1 AND 100);
