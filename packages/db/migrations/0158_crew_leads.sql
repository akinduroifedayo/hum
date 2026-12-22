-- Which members lead a crew (#1313), as the crew's editors designated them.
-- It grants no permission: whoever reads it still checks the person's role,
-- access and membership.
ALTER TABLE site_crew
  ADD COLUMN lead_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (hum_person_list_ok(lead_ids));

CREATE FUNCTION hum_site_crew_lead_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Leaving the crew ends the designation, so coming back doesn't restore it.
  IF TG_OP = 'UPDATE' AND NEW.lead_ids = OLD.lead_ids THEN
    NEW.lead_ids := (
      SELECT coalesce(jsonb_agg(v ORDER BY n), '[]'::jsonb)
      FROM jsonb_array_elements_text(NEW.lead_ids) WITH ORDINALITY AS l (v, n)
      WHERE NEW.member_ids ? v);
  END IF;
  -- As with members, only people designated now must be eligible: a lead whose
  -- role or access ended later never blocks another edit to the crew.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(NEW.lead_ids) v
    WHERE NOT NEW.member_ids ? v
       OR ((TG_OP = 'INSERT' OR NOT OLD.lead_ids ? v)
           AND (NEW.archived_at IS NOT NULL
                OR NOT hum_site_worker(NEW.site_id, v)
                OR NOT EXISTS (
                  SELECT 1 FROM site_member m
                  WHERE m.site_id = NEW.site_id AND m.person_id = v
                    AND m.deleted_at IS NULL AND 'Team lead' = ANY (m.roles))))) THEN
    RAISE EXCEPTION 'site_crew_lead_invalid';
  END IF;
  RETURN NEW;
END;
$$;

-- After `hum_a_site_crew_rules` judges the members, before the record stamp.
CREATE TRIGGER hum_b_site_crew_lead_rules BEFORE INSERT OR UPDATE ON site_crew
  FOR EACH ROW EXECUTE FUNCTION hum_site_crew_lead_rules();
