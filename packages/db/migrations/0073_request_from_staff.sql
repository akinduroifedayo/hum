-- Roles rule 7, *Staff send requests too* (#905): a request sent in Hum by a
-- person with a staff role at the site. It is never counted against the open
-- request link limits (per code, per device, per address), so staff neither
-- meet those limits nor use up a public label's hourly budget. Set once, when
-- the request is sent; a link sender (no account) never sets it.
ALTER TABLE request ADD COLUMN from_staff boolean NOT NULL DEFAULT false;

CREATE FUNCTION hum_request_from_staff() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.from_staff AND hum_current_actor() LIKE 'request:%' THEN
      RAISE EXCEPTION 'request_actor';
    END IF;
  ELSIF NEW.from_staff IS DISTINCT FROM OLD.from_staff THEN
    RAISE EXCEPTION 'request_fixed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_request_from_staff BEFORE INSERT OR UPDATE ON request
  FOR EACH ROW EXECUTE FUNCTION hum_request_from_staff();
