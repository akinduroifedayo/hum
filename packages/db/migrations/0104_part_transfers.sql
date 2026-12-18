-- One physical shipment and one cost-free sync projection per participating site.
CREATE TABLE part_transfer (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site(id),
  destination_site_id uuid NOT NULL REFERENCES site(id),
  part_id uuid NOT NULL REFERENCES part(id),
  source_part_bin_id uuid NOT NULL REFERENCES part_bin(id),
  destination_bin_id uuid NOT NULL REFERENCES storeroom_bin(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  source_on_hand numeric(14,3) NOT NULL CHECK (source_on_hand >= quantity),
  dispatched_at timestamptz NOT NULL,
  dispatch_key text NOT NULL,
  shipment_date date NOT NULL,
  original_currency char(3) NOT NULL CHECK (original_currency ~ '^[A-Z]{3}$'),
  receiving_currency char(3) NOT NULL CHECK (receiving_currency ~ '^[A-Z]{3}$'),
  original_value numeric(16,4) NOT NULL CHECK (original_value >= 0),
  has_cost_basis boolean NOT NULL,
  rate numeric(20,8) CHECK (rate > 0),
  converted_value numeric(16,4) CHECK (converted_value >= 0),
  rate_recorded_at timestamptz,
  rate_recorded_by uuid REFERENCES person(id),
  receipt_change_id uuid UNIQUE,
  receipt_key text,
  destination_part_bin_id uuid REFERENCES part_bin(id),
  destination_on_hand numeric(14,3),
  received_at timestamptz,
  received_by uuid REFERENCES person(id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CHECK ((rate IS NULL) = (rate_recorded_at IS NULL) AND (rate IS NULL) = (rate_recorded_by IS NULL)),
  CHECK (CASE WHEN original_currency = receiving_currency
    THEN rate IS NULL AND converted_value IS NOT NULL AND converted_value = original_value
    WHEN rate IS NULL THEN converted_value IS NULL
    ELSE converted_value IS NOT NULL AND converted_value = round(original_value * rate, 4) END),
  CHECK ((received_at IS NULL) = (receipt_change_id IS NULL)
     AND (received_at IS NULL) = (receipt_key IS NULL)
     AND (received_at IS NULL) = (destination_on_hand IS NULL)
     AND (received_at IS NULL) = (destination_part_bin_id IS NULL)
     AND (received_at IS NULL) = (received_by IS NULL)),
  CHECK (received_at IS NULL OR (received_at >= dispatched_at AND converted_value IS NOT NULL))
);
CREATE INDEX part_transfer_site_history_idx ON part_transfer(site_id, dispatched_at DESC, id);
CREATE INDEX part_transfer_destination_history_idx ON part_transfer(destination_site_id, dispatched_at DESC, id);

CREATE FUNCTION hum_part_transfer_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.site_id, NEW.destination_site_id, NEW.part_id, NEW.source_part_bin_id,
        NEW.destination_bin_id, NEW.quantity, NEW.source_on_hand, NEW.dispatched_at,
        NEW.dispatch_key, NEW.shipment_date, NEW.original_currency, NEW.receiving_currency,
        NEW.original_value, NEW.has_cost_basis) IS DISTINCT FROM
       (OLD.id, OLD.site_id, OLD.destination_site_id, OLD.part_id, OLD.source_part_bin_id,
        OLD.destination_bin_id, OLD.quantity, OLD.source_on_hand, OLD.dispatched_at,
        OLD.dispatch_key, OLD.shipment_date, OLD.original_currency, OLD.receiving_currency,
        OLD.original_value, OLD.has_cost_basis)
      OR OLD.received_at IS NOT NULL
      OR (OLD.rate IS NOT NULL AND (NEW.rate, NEW.rate_recorded_at, NEW.rate_recorded_by)
        IS DISTINCT FROM (OLD.rate, OLD.rate_recorded_at, OLD.rate_recorded_by)) THEN
      RAISE EXCEPTION 'part_transfer_fixed';
    END IF;
  ELSE
    IF NEW.rate IS NOT NULL OR NEW.received_at IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM part_bin pb
      JOIN site src ON src.id = pb.site_id
      JOIN storeroom_bin dst_bin ON dst_bin.id = NEW.destination_bin_id
      JOIN site dst ON dst.id = dst_bin.site_id
      JOIN part p ON p.id = pb.part_id
      WHERE pb.id = NEW.source_part_bin_id AND pb.part_id = NEW.part_id
        AND src.id = NEW.site_id AND dst.id = NEW.destination_site_id
        AND pb.bin_id <> dst_bin.id AND src.organisation_id = dst.organisation_id
        AND src.currency = NEW.original_currency AND dst.currency = NEW.receiving_currency
        AND (p.site_id IS NULL OR (p.site_id = src.id AND p.site_id = dst.id))
        AND NEW.shipment_date = (NEW.dispatched_at AT TIME ZONE src.time_zone)::date
    ) THEN
      RAISE EXCEPTION 'part_transfer_scope';
    END IF;
  END IF;
  IF NEW.destination_part_bin_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM part_bin pb WHERE pb.id = NEW.destination_part_bin_id
      AND pb.site_id = NEW.destination_site_id AND pb.bin_id = NEW.destination_bin_id
      AND pb.part_id = NEW.part_id
  ) THEN
    RAISE EXCEPTION 'part_transfer_receipt_scope';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_part_transfer_rules BEFORE INSERT OR UPDATE ON part_transfer
  FOR EACH ROW EXECUTE FUNCTION hum_part_transfer_rules();
SELECT hum_attach_record_table('part_transfer');

CREATE TABLE part_transfer_site (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site(id),
  transfer_id uuid NOT NULL REFERENCES part_transfer(id),
  part_id uuid NOT NULL REFERENCES part(id),
  snapshot jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  UNIQUE (transfer_id, site_id)
);
CREATE INDEX part_transfer_site_sync_idx ON part_transfer_site (site_id, sync_seq);

CREATE FUNCTION hum_part_transfer_site_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id, NEW.site_id, NEW.transfer_id, NEW.part_id)
       IS DISTINCT FROM (OLD.id, OLD.site_id, OLD.transfer_id, OLD.part_id) THEN
    RAISE EXCEPTION 'part_transfer_site_fixed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM part_transfer t WHERE t.id = NEW.transfer_id AND t.part_id = NEW.part_id
       AND NEW.site_id IN (t.site_id, t.destination_site_id)
       AND (NEW.site_id <> t.site_id OR NEW.id = t.id)
  ) THEN
    RAISE EXCEPTION 'part_transfer_site_scope';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_part_transfer_site_rules BEFORE INSERT OR UPDATE ON part_transfer_site
  FOR EACH ROW EXECUTE FUNCTION hum_part_transfer_site_rules();
SELECT hum_attach_record_table('part_transfer_site');
