-- What people say about temporary fixes (#1726, Hum M6.5).
--
-- A fix is named by its work order and round: how many times the work order
-- had come back from Complete or Closed (`work_order_event`) when the fix was
-- made. Each row is one statement about it, kept as it was said: it was
-- temporary, a work order is to fix it for good, that repair did or didn't, or
-- it was resolved elsewhere. Whether a fix is outstanding is worked out from
-- these rows and the events each time, and never stored.

CREATE TABLE temporary_fix_record (
  -- Made by whoever sends it, so a retry names the same record.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  -- The work order the fix was made on, and its round.
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  round integer NOT NULL CHECK (round >= 0),
  kind text NOT NULL CHECK (kind IN ('mark', 'link', 'answer', 'resolve')),
  -- The work order that is to fix it for good, and for an answer its round.
  repair_id uuid REFERENCES work_order (id),
  repair_round integer CHECK (repair_round >= 0),
  answer text CHECK (answer IN ('yes', 'no', 'unsure')),
  -- The answers the person saw and changed.
  replaces uuid[] NOT NULL DEFAULT '{}',
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  CONSTRAINT temporary_fix_record_shape CHECK (
    (repair_id IS NOT NULL) = (kind IN ('link', 'answer'))
    AND (repair_round IS NOT NULL) = (kind = 'answer')
    AND (answer IS NOT NULL) = (kind = 'answer')
    AND (reason IS NOT NULL) = (kind = 'resolve')
    AND (kind = 'answer' OR replaces = '{}')),
  CONSTRAINT temporary_fix_record_other_work CHECK (repair_id <> work_order_id),
  -- When the person decided, by the device's clock (never later than Hum's).
  decided_at timestamptz NOT NULL,
  decided_by_name text NOT NULL DEFAULT '',
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE UNIQUE INDEX temporary_fix_record_one_mark
  ON temporary_fix_record (work_order_id, round) WHERE kind = 'mark';
CREATE UNIQUE INDEX temporary_fix_record_one_link
  ON temporary_fix_record (work_order_id, round, repair_id) WHERE kind = 'link';
CREATE INDEX temporary_fix_record_site_sync_idx ON temporary_fix_record (site_id, sync_seq);
CREATE INDEX temporary_fix_record_work_order_idx ON temporary_fix_record (work_order_id);
CREATE INDEX temporary_fix_record_repair_idx ON temporary_fix_record (repair_id)
  WHERE repair_id IS NOT NULL;

CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON temporary_fix_record
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON temporary_fix_record
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON temporary_fix_record
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- What holds for every writer: the work orders are at the site, and a
-- statement about a fix follows its mark, an answer its link too. Who may say
-- it, and when, is the server's to judge (`decideTemporaryFix`). The work
-- orders are locked by id, as the server and 0227 do.
CREATE FUNCTION hum_temporary_fix_record_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM work_order w WHERE w.id IN (NEW.work_order_id, NEW.repair_id)
    ORDER BY w.id FOR NO KEY UPDATE;
  IF EXISTS (SELECT 1 FROM work_order w
             WHERE w.id IN (NEW.work_order_id, NEW.repair_id)
               AND (w.site_id <> NEW.site_id OR w.deleted_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'temporary_fix_work_missing';
  END IF;
  IF NEW.kind <> 'mark' AND NOT EXISTS (
    SELECT 1 FROM temporary_fix_record r
    WHERE r.kind = 'mark' AND r.work_order_id = NEW.work_order_id AND r.round = NEW.round
  ) THEN
    RAISE EXCEPTION 'temporary_fix_missing';
  END IF;
  IF NEW.kind = 'answer' AND NOT EXISTS (
    SELECT 1 FROM temporary_fix_record r
    WHERE r.kind = 'link' AND r.work_order_id = NEW.work_order_id AND r.round = NEW.round
      AND r.repair_id = NEW.repair_id
  ) THEN
    RAISE EXCEPTION 'temporary_fix_not_linked';
  END IF;
  NEW.decided_at := least(NEW.decided_at, clock_timestamp());
  NEW.decided_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_temporary_fix_record_rules BEFORE INSERT ON temporary_fix_record
  FOR EACH ROW EXECUTE FUNCTION hum_temporary_fix_record_rules();
-- 0227 asks each later table that names a work order to refuse an undone one.
CREATE TRIGGER hum_undone_work_order
  BEFORE INSERT OR UPDATE OF work_order_id, repair_id ON temporary_fix_record
  FOR EACH ROW EXECUTE FUNCTION hum_undone_work_order('work_order_id', 'repair_id');
CREATE TRIGGER hum_temporary_fix_record_audit AFTER INSERT ON temporary_fix_record
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();
