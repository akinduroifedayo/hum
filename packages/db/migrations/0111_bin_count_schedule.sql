ALTER TABLE storeroom_bin ADD COLUMN count_priority boolean NOT NULL DEFAULT false;

ALTER TABLE part_bin ADD COLUMN last_completed_count_at timestamptz;

ALTER TABLE site ADD COLUMN count_approval_threshold numeric(16, 4)
  CHECK (count_approval_threshold >= 0);
