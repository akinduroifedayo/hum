-- Asset states, moves, retiring and restoring (#71, Assets rules 2 and 3,
-- Foundation rule 11). An asset now moves, carrying its child assets, and
-- changes state; a Retired asset stays read-only. The rows one change touches
-- are checked together at the end of the change, so a tree is never left
-- half moved: a child sits in its parent's location, never under itself, and
-- nothing in use sits under a Retired asset.

CREATE OR REPLACE FUNCTION hum_asset_place() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  place location%ROWTYPE;
  parent asset%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.state = 'retired' THEN
      IF (NEW.name, NEW.make, NEW.model, NEW.serial_number, NEW.installed_on,
          NEW.asset_type_id, NEW.field_values, NEW.deleted_at)
         IS DISTINCT FROM
         (OLD.name, OLD.make, OLD.model, OLD.serial_number, OLD.installed_on,
          OLD.asset_type_id, OLD.field_values, OLD.deleted_at)
         OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
         OR NEW.state NOT IN ('retired', 'in_storage') THEN
        RAISE EXCEPTION 'asset_retired';
      END IF;
      -- A Retired asset only travels with the parent it sits under, and is
      -- restored where it is.
      IF NEW.location_id IS DISTINCT FROM OLD.location_id
         AND (NEW.parent_id IS NULL OR NEW.state <> 'retired') THEN
        RAISE EXCEPTION 'asset_retired';
      END IF;
    END IF;

    IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN
      SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
      IF NOT FOUND OR place.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'asset_location_missing';
      END IF;
      IF place.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'asset_location_other_site';
      END IF;
    END IF;

    IF NEW.parent_id IS DISTINCT FROM OLD.parent_id AND NEW.parent_id IS NOT NULL THEN
      IF NEW.parent_id = NEW.id THEN
        RAISE EXCEPTION 'asset_move_cycle';
      END IF;
      SELECT * INTO parent FROM asset WHERE id = NEW.parent_id FOR SHARE;
      IF NOT FOUND OR parent.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'asset_parent_missing';
      END IF;
      IF parent.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'asset_parent_other_site';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.state = 'retired' THEN
    RAISE EXCEPTION 'asset_created_retired';
  END IF;

  SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
  IF NOT FOUND OR place.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'asset_location_missing';
  END IF;
  IF place.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'asset_location_other_site';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO parent FROM asset WHERE id = NEW.parent_id FOR SHARE;
    IF NOT FOUND OR parent.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'asset_parent_missing';
    END IF;
    IF parent.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'asset_parent_other_site';
    END IF;
    IF parent.location_id <> NEW.location_id THEN
      RAISE EXCEPTION 'asset_parent_other_location';
    END IF;
    IF parent.state = 'retired' THEN
      RAISE EXCEPTION 'asset_parent_retired';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- The tree after a change, judged on the rows as they are when the change
-- ends (the server runs SET CONSTRAINTS ALL IMMEDIATE before it answers).
CREATE FUNCTION hum_asset_tree_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  me asset%ROWTYPE;
  parent asset%ROWTYPE;
  up uuid;
BEGIN
  SELECT * INTO me FROM asset WHERE id = NEW.id;
  IF me.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  IF me.parent_id IS NOT NULL THEN
    SELECT * INTO parent FROM asset WHERE id = me.parent_id;
    IF parent.location_id <> me.location_id THEN
      RAISE EXCEPTION 'asset_parent_other_location';
    END IF;
    IF parent.state = 'retired' AND me.state <> 'retired' THEN
      RAISE EXCEPTION 'asset_parent_retired';
    END IF;
    up := parent.parent_id;
    WHILE up IS NOT NULL LOOP
      IF up = me.id THEN
        RAISE EXCEPTION 'asset_move_cycle';
      END IF;
      SELECT a.parent_id INTO up FROM asset a WHERE a.id = up;
    END LOOP;
  END IF;

  -- A child made while its parent moved would be left behind.
  IF EXISTS (SELECT 1 FROM asset c
             WHERE c.parent_id = me.id AND c.deleted_at IS NULL
               AND c.location_id <> me.location_id) THEN
    RAISE EXCEPTION 'asset_parent_other_location';
  END IF;
  IF me.state = 'retired'
     AND EXISTS (SELECT 1 FROM asset c
                 WHERE c.parent_id = me.id AND c.deleted_at IS NULL
                   AND c.state <> 'retired') THEN
    RAISE EXCEPTION 'asset_children_in_use';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER hum_asset_tree_check
  AFTER UPDATE OF location_id, parent_id, state ON asset
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION hum_asset_tree_check();

-- What each state change, move, retire and restore did to one asset, kept
-- for good (Assets rule 2, Foundation rule 11). audit_entry keeps every
-- row's before and after; this adds what the person meant: the kind of
-- change, its reason, the role they acted in and, for the assets a change
-- carried along, which asset it was made on. Places are ids, so a rename or
-- a later move never changes what an event says.
CREATE TABLE asset_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  asset_id uuid NOT NULL REFERENCES asset (id),
  -- state, move, retire, restore: the change made on this asset.
  -- moved_with_parent, moved_up, retired_with_parent: what a change on
  -- cause_asset_id did to it.
  kind text NOT NULL CHECK (kind IN ('state', 'move', 'retire', 'restore',
                                     'moved_with_parent', 'moved_up',
                                     'retired_with_parent')),
  cause_asset_id uuid REFERENCES asset (id),
  CHECK ((cause_asset_id IS NULL) = (kind IN ('state', 'move', 'retire', 'restore'))),
  from_state text NOT NULL
    CHECK (from_state IN ('in_service', 'out_of_service', 'in_storage', 'retired')),
  to_state text NOT NULL
    CHECK (to_state IN ('in_service', 'out_of_service', 'in_storage', 'retired')),
  from_location_id uuid NOT NULL REFERENCES location (id),
  from_parent_id uuid REFERENCES asset (id),
  to_location_id uuid NOT NULL REFERENCES location (id),
  to_parent_id uuid REFERENCES asset (id),
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  CHECK (reason IS NOT NULL OR kind NOT IN ('retire', 'retired_with_parent', 'restore')),
  -- A retire: what happened to the child assets in use (moved up to the
  -- retired asset's place, or retired with it), and how many.
  children text CHECK (children IN ('moved_up', 'retired')),
  child_count integer CHECK (child_count > 0),
  CHECK ((children IS NULL) = (child_count IS NULL)),
  CHECK (children IS NULL OR kind = 'retire'),
  -- The role the person acted in, and whether it was their company role.
  role text NOT NULL,
  company_role boolean NOT NULL,
  -- Their name when they acted, so a phone shows who without a people list.
  actor_name text NOT NULL,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX asset_event_site_sync_idx ON asset_event (site_id, sync_seq);
CREATE INDEX asset_event_asset_idx ON asset_event (asset_id, created_at);
CREATE INDEX asset_event_from_location_idx ON asset_event (from_location_id, created_at);
CREATE INDEX asset_event_to_location_idx ON asset_event (to_location_id, created_at);
CREATE INDEX asset_event_from_parent_idx ON asset_event (from_parent_id, created_at);
CREATE INDEX asset_event_to_parent_idx ON asset_event (to_parent_id, created_at);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON asset_event
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON asset_event
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON asset_event
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- An event belongs to its asset's site, and so do the places it names.
CREATE FUNCTION hum_asset_event_site() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM asset a
             WHERE a.id IN (NEW.asset_id, NEW.cause_asset_id,
                            NEW.from_parent_id, NEW.to_parent_id)
               AND a.site_id <> NEW.site_id)
     OR EXISTS (SELECT 1 FROM location l
                WHERE l.id IN (NEW.from_location_id, NEW.to_location_id)
                  AND l.site_id <> NEW.site_id) THEN
    RAISE EXCEPTION 'asset_event_other_site';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_asset_event_site BEFORE INSERT ON asset_event
  FOR EACH ROW EXECUTE FUNCTION hum_asset_event_site();
