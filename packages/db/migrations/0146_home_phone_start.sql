-- A phone's own starting Home layout (#1281). `name_id` stays the choice every
-- device shares. While `phone_separate` is true, phones open `phone_name_id`
-- instead, where null is the original Home. A phone choice whose layout is
-- removed counts as none, so phones share the preference again.
ALTER TABLE home_starting_layout
  ADD COLUMN phone_separate boolean NOT NULL DEFAULT false,
  ADD COLUMN phone_name_id uuid REFERENCES home_layout_name (id),
  ADD CONSTRAINT home_starting_layout_phone
    CHECK (phone_separate OR phone_name_id IS NULL);

CREATE OR REPLACE FUNCTION hum_home_starting_layout_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'home_starting_layout_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_starting_layout_not_owner';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[NEW.name_id, NEW.phone_name_id]) AS chosen (id)
    WHERE chosen.id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM home_layout_name n
      WHERE n.id = chosen.id
        AND n.site_id = NEW.site_id AND n.person_id = NEW.person_id
    )
  ) THEN
    RAISE EXCEPTION 'home_layout_name_not_owned';
  END IF;
  RETURN NEW;
END;
$$;
