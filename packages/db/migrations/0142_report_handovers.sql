-- Saved handovers and what their author decided about each line Hum drafted
-- (#1298, AI rule 6). Private like 0131's drafts: out of SYNC_REGISTRY and the
-- site's audit list. The audit trail keeps who decided what and when; the
-- figures and a person's words are redacted.
CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    WHEN 'site_ai_setting' THEN ARRAY['secret', 'secret_last4']
    WHEN 'equipment_flag_photo' THEN ARRAY['data']
    WHEN 'media_part' THEN ARRAY['data']
    WHEN 'document_part' THEN ARRAY['data']
    WHEN 'request' THEN ARRAY['token_hash', 'device_hash', 'ip_hash']
    WHEN 'media' THEN ARRAY['peaks']
    WHEN 'site_mail_setting' THEN ARRAY['password_ciphertext']
    WHEN 'time_sheet_export' THEN ARRAY['content']
    WHEN 'request_email' THEN ARRAY['address']
    WHEN 'agent_key' THEN ARRAY['key_hash']
    WHEN 'report_run' THEN ARRAY['content']
    WHEN 'report_draft' THEN ARRAY['name', 'definition']
    WHEN 'report_export' THEN ARRAY['content']
    WHEN 'report_handover' THEN ARRAY['commentary']
    WHEN 'report_handover_line' THEN ARRAY['figure', 'note']
    ELSE ARRAY[]::text[]
  END
$$;

-- `report_id` is null for a report never saved. `commentary` is the person's
-- own words; nothing in it is checked against the report.
CREATE TABLE report_handover (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  report_id uuid,
  commentary text CHECK (char_length(commentary) BETWEEN 1 AND 2000),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_handover_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id),
  CONSTRAINT report_handover_owned UNIQUE (id, site_id, person_id)
);
CREATE INDEX report_handover_person_idx
  ON report_handover (site_id, person_id) WHERE deleted_at IS NULL;

-- One line Hum drafted. `figure` is the chart and group, with the measure,
-- filters, dates and value it was chosen at in run `run_id`. `decided_run_id`
-- is the run it was confirmed or edited against. `note` is a person's own
-- words beside the line, never part of its text.
CREATE TABLE report_handover_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  handover_id uuid NOT NULL,
  place integer NOT NULL CHECK (place > 0),
  run_id uuid NOT NULL REFERENCES report_run (id),
  figure jsonb NOT NULL CHECK (jsonb_typeof(figure) = 'object'),
  decision text NOT NULL DEFAULT 'drafted'
    CHECK (decision IN ('drafted', 'confirmed', 'edited', 'rejected')),
  note text CHECK (char_length(note) BETWEEN 1 AND 2000),
  decided_run_id uuid REFERENCES report_run (id),
  decided_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_handover_line_handover
    FOREIGN KEY (handover_id, site_id, person_id)
    REFERENCES report_handover (id, site_id, person_id),
  CONSTRAINT report_handover_line_place UNIQUE (handover_id, place),
  CONSTRAINT report_handover_line_note
    CHECK ((decision = 'edited') = (note IS NOT NULL)),
  CONSTRAINT report_handover_line_evidence
    CHECK ((decision IN ('confirmed', 'edited')) = (decided_run_id IS NOT NULL)),
  CONSTRAINT report_handover_line_decided
    CHECK ((decision = 'drafted') = (decided_at IS NULL))
);
CREATE INDEX report_handover_line_decided_idx
  ON report_handover_line (site_id, decided_at) WHERE decided_at IS NOT NULL;

-- Its author writes a handover only while they can read the site and the report.
CREATE FUNCTION hum_report_handover_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT hum_reads_site(NEW.site_id, NEW.person_id)
     OR (NEW.report_id IS NOT NULL
       AND hum_report_access(NEW.report_id, NEW.person_id) IS NULL) THEN
    RAISE EXCEPTION 'report_handover_not_open';
  END IF;
  RETURN NEW;
END;
$$;

-- Whether a run is evidence for a handover's line: finished, not expired, its
-- author's, at its site and of its report. Nothing ties two runs of a report
-- never saved, so there only the run the line was drafted from counts.
CREATE FUNCTION hum_handover_evidence(
  wanted_run uuid, handover uuid, drafted_run uuid
) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM report_run r JOIN report_handover h ON h.id = handover
    WHERE r.id = wanted_run AND r.state = 'ready' AND r.deleted_at IS NULL
      AND r.expires_at > statement_timestamp()
      AND r.site_id = h.site_id AND r.person_id = h.person_id
      AND r.report_id IS NOT DISTINCT FROM h.report_id
      AND (h.report_id IS NOT NULL OR r.id = drafted_run))
$$;

-- What Hum drafted never changes, a line starts undecided, one rejected stays
-- rejected, and only its own report's run drafts, confirms or edits it.
CREATE FUNCTION hum_report_handover_line_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM report_handover h
    WHERE h.id = NEW.handover_id AND h.deleted_at IS NULL
      AND hum_reads_site(h.site_id, h.person_id)
      AND (h.report_id IS NULL
        OR hum_report_access(h.report_id, h.person_id) IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'report_handover_not_open';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.decision <> 'drafted' THEN
      RAISE EXCEPTION 'report_handover_line_undecided';
    END IF;
    IF NOT hum_handover_evidence(NEW.run_id, NEW.handover_id, NEW.run_id) THEN
      RAISE EXCEPTION 'report_handover_other_run';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.handover_id, NEW.place, NEW.run_id, NEW.figure)
     IS DISTINCT FROM (OLD.handover_id, OLD.place, OLD.run_id, OLD.figure) THEN
    RAISE EXCEPTION 'report_handover_line_kept';
  END IF;
  IF (NEW.decision, NEW.note, NEW.decided_run_id)
     IS DISTINCT FROM (OLD.decision, OLD.note, OLD.decided_run_id) THEN
    IF OLD.decision = 'rejected' OR NEW.decision = 'drafted' THEN
      RAISE EXCEPTION 'report_handover_line_final';
    END IF;
    IF NEW.decided_run_id IS NOT NULL AND NOT hum_handover_evidence(
         NEW.decided_run_id, NEW.handover_id, NEW.run_id) THEN
      RAISE EXCEPTION 'report_handover_other_run';
    END IF;
    NEW.decided_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_handover
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();
CREATE TRIGGER hum_b_report_handover_rules
  BEFORE INSERT OR UPDATE ON report_handover
  FOR EACH ROW EXECUTE FUNCTION hum_report_handover_rules();
CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_handover_line
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();
CREATE TRIGGER hum_b_report_handover_line_rules
  BEFORE INSERT OR UPDATE ON report_handover_line
  FOR EACH ROW EXECUTE FUNCTION hum_report_handover_line_rules();

SELECT hum_attach_record_table('report_handover');
SELECT hum_attach_record_table('report_handover_line');
