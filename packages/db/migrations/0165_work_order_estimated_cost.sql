ALTER TABLE work_order
  ADD COLUMN estimated_cost numeric
    CONSTRAINT work_order_estimated_cost_valid
    CHECK (estimated_cost >= 0 AND estimated_cost < 10000000000
      AND estimated_cost = round(estimated_cost, 2));

CREATE FUNCTION hum_work_order_estimated_cost_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'work_order_locked';
END;
$$;

CREATE TRIGGER hum_work_order_estimated_cost_lock
  BEFORE UPDATE OF estimated_cost ON work_order
  FOR EACH ROW WHEN (OLD.status IN ('closed', 'cancelled')
    AND OLD.estimated_cost IS DISTINCT FROM NEW.estimated_cost)
  EXECUTE FUNCTION hum_work_order_estimated_cost_lock();
