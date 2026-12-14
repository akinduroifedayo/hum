-- Proposals to change a PM's interval (#526; PM rule 14, AI rules 1 to 11).
--
-- Each time a PM's cycle ends with the work done, Hum may look at its last
-- completed cycles and propose a shorter or longer interval. The proposal is
-- its own record, written by `system:ai`, tied to the PM version it read: it
-- shows only while that is the PM's current version. A person approves it,
-- and the normal PM save makes the next version, or dismisses it with a
-- reason. Hum builds the evidence from the PM's own records; nothing the
-- model wrote is kept.

CREATE TABLE pm_interval_proposal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  pm_id uuid NOT NULL,
  -- The PM version Hum read.
  pm_version_id uuid NOT NULL REFERENCES pm_version (id),
  -- Only the trigger that changes is filled; both when both change.
  from_interval_days integer CHECK (from_interval_days > 0),
  to_interval_days integer CHECK (to_interval_days > 0),
  from_meter_interval double precision CHECK (from_meter_interval > 0),
  to_meter_interval double precision CHECK (to_meter_interval > 0),
  -- `IntervalEvidence` in `@hum/session`, built by the server from records.
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'object'),
  evidence_count integer NOT NULL CHECK (evidence_count >= 0),
  -- Visits saved a year, for a longer interval only.
  visits_saved integer CHECK (visits_saved > 0),
  state text NOT NULL DEFAULT 'ready' CHECK (state IN ('ready', 'approved', 'dismissed')),
  dismiss_reason text CHECK (length(btrim(dismiss_reason)) BETWEEN 1 AND 500),
  -- The PM version an approval made.
  result_version_id uuid REFERENCES pm_version (id),
  decided_by text,
  decided_by_name text,
  decided_at timestamptz,
  CHECK ((from_interval_days IS NULL) = (to_interval_days IS NULL)),
  CHECK ((from_meter_interval IS NULL) = (to_meter_interval IS NULL)),
  CHECK (to_interval_days IS NOT NULL OR to_meter_interval IS NOT NULL),
  CHECK (to_interval_days IS DISTINCT FROM from_interval_days
         OR to_meter_interval IS DISTINCT FROM from_meter_interval),
  CHECK ((state = 'approved') = (result_version_id IS NOT NULL)),
  CHECK ((state = 'dismissed') = (dismiss_reason IS NOT NULL)),
  CHECK (num_nulls(decided_by, decided_by_name, decided_at)
         = CASE WHEN state = 'ready' THEN 3 ELSE 0 END),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  FOREIGN KEY (site_id, pm_id) REFERENCES pm (site_id, id)
);
-- One waiting proposal per PM version.
CREATE UNIQUE INDEX pm_interval_proposal_waiting_idx ON pm_interval_proposal (pm_version_id)
  WHERE state = 'ready';
CREATE INDEX pm_interval_proposal_pm_idx ON pm_interval_proposal (pm_id, created_at DESC);
CREATE INDEX pm_interval_proposal_result_idx ON pm_interval_proposal (result_version_id)
  WHERE result_version_id IS NOT NULL;
CREATE INDEX pm_interval_proposal_site_idx ON pm_interval_proposal (site_id, state, decided_at);

-- Only Hum proposes, and only a person decides, once.
CREATE FUNCTION hum_pm_interval_proposal_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF actor <> 'system:ai' OR NEW.state <> 'ready' THEN
      RAISE EXCEPTION 'pm_interval_proposal_kept';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pm_version v
                   WHERE v.id = NEW.pm_version_id AND v.pm_id = NEW.pm_id
                     AND v.site_id = NEW.site_id) THEN
      RAISE EXCEPTION 'pm_interval_proposal_invalid';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT hum_signed_in_person(actor) THEN
    RAISE EXCEPTION 'pm_interval_proposal_needs_person';
  END IF;
  IF OLD.state <> 'ready' THEN
    RAISE EXCEPTION 'pm_interval_proposal_decided';
  END IF;
  IF NEW.state = 'ready' OR NEW.deleted_at IS NOT NULL
     OR (NEW.site_id, NEW.pm_id, NEW.pm_version_id, NEW.from_interval_days, NEW.to_interval_days,
         NEW.from_meter_interval, NEW.to_meter_interval, NEW.evidence, NEW.evidence_count,
         NEW.visits_saved)
        IS DISTINCT FROM
        (OLD.site_id, OLD.pm_id, OLD.pm_version_id, OLD.from_interval_days, OLD.to_interval_days,
         OLD.from_meter_interval, OLD.to_meter_interval, OLD.evidence, OLD.evidence_count,
         OLD.visits_saved) THEN
    RAISE EXCEPTION 'pm_interval_proposal_kept';
  END IF;
  IF NEW.result_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pm_version v
    WHERE v.id = NEW.result_version_id AND v.pm_id = NEW.pm_id
      AND v.number > (SELECT b.number FROM pm_version b WHERE b.id = NEW.pm_version_id)) THEN
    RAISE EXCEPTION 'pm_interval_proposal_invalid';
  END IF;
  NEW.decided_by := actor;
  NEW.decided_by_name := hum_actor_name(actor);
  NEW.decided_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_interval_proposal_rules BEFORE INSERT OR UPDATE ON pm_interval_proposal
  FOR EACH ROW EXECUTE FUNCTION hum_pm_interval_proposal_rules();
SELECT hum_attach_record_table('pm_interval_proposal');

-- Bookkeeping, not a record: per PM, the last cycle Hum looked at and how
-- many times it tried. `retry_at` is when an unanswered look may try again,
-- and null once the look is done. Not audited, never synced.
CREATE TABLE pm_interval_look (
  pm_id uuid PRIMARY KEY REFERENCES pm (id),
  site_id uuid NOT NULL REFERENCES site (id),
  cycle_index integer NOT NULL CHECK (cycle_index >= 0),
  tries integer NOT NULL CHECK (tries > 0),
  retry_at timestamptz,
  looked_at timestamptz NOT NULL DEFAULT now()
);
