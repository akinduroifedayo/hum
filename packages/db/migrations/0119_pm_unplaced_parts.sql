-- #559: record the zero-cover needs made with a new Preventive work order.
ALTER TABLE work_order ADD COLUMN pm_unplaced_parts jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(pm_unplaced_parts) = 'array');
