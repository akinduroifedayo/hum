CREATE FUNCTION hum_site_currency_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.cost_target_monthly := NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_site_currency_change BEFORE UPDATE ON site
  FOR EACH ROW WHEN (OLD.currency IS DISTINCT FROM NEW.currency)
  EXECUTE FUNCTION hum_site_currency_change();
