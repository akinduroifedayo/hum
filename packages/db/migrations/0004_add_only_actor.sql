-- Add-only tables take created_by from the transaction's actor (#64). A
-- column default alone let an insert supply any created_by, and with it a
-- forged audit entry for a failed sign-in. hum_current_actor() refuses an
-- insert with no actor, and any supplied value is ignored. The schema
-- contract requires this trigger on every add-only table.

CREATE FUNCTION hum_add_only_stamp() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.created_by := hum_current_actor();
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON audit_entry
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON sync_change
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON sign_in_failure
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
