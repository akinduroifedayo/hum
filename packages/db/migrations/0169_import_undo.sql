-- Undo an import (#1478; Import rules 2, 16 and 17). What the batch created is
-- soft-deleted, so phones drop it as they drop any removed record. A Retired
-- asset can't be removed: it stays with the assets of its batch it sits under,
-- each marked here.
ALTER TABLE asset ADD COLUMN undone_at timestamptz;

ALTER TABLE import_batch
  ADD COLUMN undone_at timestamptz,
  ADD COLUMN undone_by text,
  ADD CONSTRAINT import_batch_undone_check
    CHECK ((undone_at IS NULL) = (undone_by IS NULL));

-- What an undo kept and why, for its report: a later import can bring the
-- record back, and the report still says what this undo did. A kind that a
-- later import brings in adds its own reasons here.
CREATE TABLE import_batch_kept (
  site_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  record_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('retired', 'linked')),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  PRIMARY KEY (batch_id, record_id),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id)
);
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON import_batch_kept
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON import_batch_kept
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON import_batch_kept
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

-- Nothing new may point at a removed or undone asset or location. The undo
-- holds its records FOR UPDATE, so a write that raced it waits here, then
-- sees them gone. Arguments come in threes: the column (or `column.key` in a
-- JSON one), the table it names and the refusal, which is the one each table
-- already gives for a missing record.
CREATE FUNCTION hum_undone_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  path text[];
  link uuid;
  gone boolean;
BEGIN
  FOR i IN 0 .. TG_NARGS - 1 BY 3 LOOP
    path := string_to_array(TG_ARGV[i], '.');
    link := (to_jsonb(NEW) #>> path)::uuid;
    CONTINUE WHEN link IS NULL;
    CONTINUE WHEN TG_OP = 'UPDATE' AND (to_jsonb(OLD) #>> path)::uuid = link;
    IF TG_ARGV[i + 1] = 'asset' THEN
      SELECT a.deleted_at IS NOT NULL OR a.undone_at IS NOT NULL INTO gone
      FROM asset a WHERE a.id = link FOR KEY SHARE;
    ELSE
      SELECT l.deleted_at IS NOT NULL INTO gone
      FROM location l WHERE l.id = link FOR KEY SHARE;
    END IF;
    IF gone THEN
      RAISE EXCEPTION USING MESSAGE = TG_ARGV[i + 2], ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_undone_link BEFORE INSERT OR UPDATE OF parent_id ON location
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'parent_id', 'location', 'location_parent_missing');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF location_id, parent_id ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'location_id', 'location', 'asset_location_missing',
    'parent_id', 'asset', 'asset_parent_missing');
-- An asset that an undone import kept still moves with the asset above it, so
-- history may name it. The asset rows in the same command hold the asset links.
CREATE TRIGGER hum_undone_link BEFORE INSERT ON asset_event
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'from_location_id', 'location', 'asset_location_missing',
    'to_location_id', 'location', 'asset_location_missing');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF location_id, near_asset_id, asset_id ON equipment_flag
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'location_id', 'location', 'flag_location_missing',
    'near_asset_id', 'asset', 'flag_asset_missing',
    'asset_id', 'asset', 'flag_asset_missing');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id, location_id ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'work_order_asset_missing',
    'location_id', 'location', 'work_order_location_missing');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id ON work_order_checkpoint
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'work_order_checkpoint_invalid');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id, location_id ON document
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'document_owner_missing',
    'location_id', 'location', 'document_owner_missing');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id, location_id ON request
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'request_place_missing',
    'location_id', 'location', 'request_place_missing');
-- A route's stops are JSON. The server locks each stop's asset as it saves them.
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id, location_id ON pm
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'asset_missing',
    'location_id', 'location', 'pm_location_invalid');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id ON pm_ai_draft
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'pm_draft_invalid');
-- What a proposal would make or change also names records, in `proposed`. Its
-- parent is an asset or a location: a record has one id, so only one is found.
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id, location_id, proposed ON agent_proposal
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'agent_proposal_wrong_site',
    'location_id', 'location', 'agent_proposal_wrong_site',
    'proposed.asset_id', 'asset', 'agent_proposal_wrong_site',
    'proposed.location_id', 'location', 'agent_proposal_wrong_site',
    'proposed.parent_id', 'asset', 'agent_proposal_wrong_site',
    'proposed.parent_id', 'location', 'agent_proposal_wrong_site');
CREATE TRIGGER hum_undone_link BEFORE INSERT ON comment
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'comment_record_missing');
CREATE TRIGGER hum_undone_link BEFORE INSERT OR UPDATE OF asset_id ON meter
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'meter_asset_invalid');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id ON asset_downtime
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'asset_downtime_link_missing');
CREATE TRIGGER hum_undone_link BEFORE INSERT OR UPDATE OF asset_id ON asset_part
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'asset_missing');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id, location_id, recharged_asset_id,
    recharged_location_id ON part_movement
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'part_movement_scope',
    'location_id', 'location', 'part_movement_scope',
    'recharged_asset_id', 'asset', 'part_movement_scope',
    'recharged_location_id', 'location', 'part_movement_scope');
CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id, location_id ON approval_rule
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'approval_rule_place_missing',
    'location_id', 'location', 'approval_rule_place_missing');
