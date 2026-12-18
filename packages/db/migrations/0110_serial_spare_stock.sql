ALTER TABLE part_opening_balance ADD COLUMN serial_number text CHECK (
  serial_number IS NULL OR (
    quantity = 1 AND serial_number = btrim(serial_number)
    AND length(serial_number) BETWEEN 1 AND 120
  )
);
CREATE UNIQUE INDEX part_opening_balance_serial
  ON part_opening_balance (part_id, serial_number) WHERE serial_number IS NOT NULL;

ALTER TABLE part_transfer ADD COLUMN serial_numbers text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(serial_numbers) = 0 OR cardinality(serial_numbers) = quantity);

CREATE FUNCTION hum_part_transfer_serials_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.serial_numbers IS DISTINCT FROM OLD.serial_numbers THEN
    RAISE EXCEPTION 'part_transfer_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_part_transfer_serials_fixed
  BEFORE UPDATE OF serial_numbers ON part_transfer
  FOR EACH ROW EXECUTE FUNCTION hum_part_transfer_serials_fixed();

CREATE VIEW available_part_serial AS
WITH serial_positions AS (
  SELECT o.site_id, o.part_id, o.part_bin_id, o.serial_number, o.sync_seq, true AS available
  FROM part_opening_balance o
  WHERE o.serial_number IS NOT NULL AND o.deleted_at IS NULL
  UNION ALL
  SELECT m.site_id, m.part_id, m.part_bin_id, m.serial_number, m.sync_seq,
    m.issue_id IS NOT NULL AS available
  FROM part_movement m
  WHERE m.serial_number IS NOT NULL
  UNION ALL
  SELECT t.destination_site_id, t.part_id, t.destination_part_bin_id, s.serial_number,
    t.sync_seq, t.received_at IS NOT NULL AS available
  FROM part_transfer t CROSS JOIN LATERAL unnest(t.serial_numbers) s(serial_number)
), latest_position AS (
  SELECT DISTINCT ON (part_id, serial_number) *
  FROM serial_positions
  ORDER BY part_id, serial_number, sync_seq DESC
)
SELECT site_id, part_id, part_bin_id, serial_number
FROM latest_position
WHERE available;
