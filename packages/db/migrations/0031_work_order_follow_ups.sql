ALTER TABLE work_order
  ADD COLUMN follow_up_of uuid REFERENCES work_order (id);

CREATE INDEX work_order_follow_up_of_idx ON work_order (follow_up_of)
  WHERE follow_up_of IS NOT NULL;

CREATE FUNCTION hum_work_order_follow_up_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.follow_up_of IS DISTINCT FROM OLD.follow_up_of THEN
      RAISE EXCEPTION 'work_order_follow_up_fixed';
    END IF;
  ELSIF NEW.follow_up_of IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM work_order source
    WHERE source.id = NEW.follow_up_of AND source.site_id = NEW.site_id
      AND source.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'work_order_follow_up_missing';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_c_work_order_follow_up_rules
  BEFORE INSERT OR UPDATE OF follow_up_of ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_follow_up_rules();
