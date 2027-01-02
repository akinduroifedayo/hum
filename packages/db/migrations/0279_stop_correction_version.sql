-- The stop version that accepted the current failure ruling (#1736).
-- Its audit entry gives the server revision and reason even when one phone
-- sends two corrections at the same time. Older rows keep their history.
ALTER TABLE asset_downtime ADD COLUMN failed_correction_version integer
  CHECK (failed_correction_version IS NULL OR failed_correction_version BETWEEN 1 AND version
    AND coalesce(answered #> '{failed,corrected}' = 'true', false));
