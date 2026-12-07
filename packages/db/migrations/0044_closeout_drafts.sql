-- Close-out from a photo and a spoken note (#165; WO rules 10, 11; AI rules
-- 1, 4, 6, 9).
--
-- Hum's AI drafts problem, cause, remedy, parts used and any follow-up from
-- a work order's recording, never time worked. The draft is its own record,
-- written by `system:ai`, so the close-out's fields only ever hold what a
-- person typed or accepted, and the close-out's own rules (an edit clears
-- the confirm) stay as they are. A person dismisses the draft or confirms
-- it; confirming writes Hum's values only into fields still empty, through
-- the normal close-out path, and leaves one add-only ledger row per drafted
-- field saying who decided and whether it was confirmed, edited or left out
-- (AI rule 6). `confirmed_at` on the draft is set once and never cleared,
-- so the recording keep rule `until_confirmed` counts from it.
--
-- While a draft is pending (a live recording, drafting on at the site and
-- no dismissed draft), Complete goes ahead without the typed fields and the
-- confirm; time and the checklist still hold it, and Close by hand or
-- automatically waits for everything as before. Whether the site drafts is
-- the server's AI setting, so the server says so for the one work order it
-- completes (`hum.closeout_draft_pending`) and the database checks the rest.

-- The language a site's drafts are filled in (AI rule 9). `siteLanguages`
-- in `@hum/session` is the list an Admin picks from.
ALTER TABLE site ADD COLUMN language text NOT NULL DEFAULT 'en'
  CHECK (language ~ '^[a-z]{2,3}$');

CREATE FUNCTION hum_closeout_proposal_ok(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT p IS NULL OR (
    jsonb_typeof(p) = 'object'
    AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k)
        = ARRAY['cause', 'follow_up', 'parts_used', 'problem', 'remedy']
    AND hum_closeout_pick_ok(nullif(p -> 'problem', 'null'::jsonb))
    AND hum_closeout_pick_ok(nullif(p -> 'cause', 'null'::jsonb))
    AND hum_closeout_pick_ok(nullif(p -> 'remedy', 'null'::jsonb))
    AND hum_closeout_parts_ok(nullif(p -> 'parts_used', 'null'::jsonb))
    AND (jsonb_typeof(p -> 'follow_up') = 'null' OR (
      jsonb_typeof(p -> 'follow_up') = 'object'
      AND (SELECT array_agg(k) FROM jsonb_object_keys(p -> 'follow_up') k) = ARRAY['title']
      AND jsonb_typeof(p -> 'follow_up' -> 'title') = 'string'
      AND hum_closeout_text_ok(p -> 'follow_up' ->> 'title', 200))))
$$;

CREATE TABLE closeout_draft (
  -- The work order's own id: one draft per work order.
  id uuid PRIMARY KEY REFERENCES work_order (id),
  site_id uuid NOT NULL REFERENCES site (id),
  state text NOT NULL CHECK (state IN ('drafting', 'ready', 'failed', 'dismissed', 'confirmed')),
  -- The recording it drafts from, and its digest then (one draft per digest).
  source_media_id uuid NOT NULL REFERENCES media (id),
  source_digest text NOT NULL,
  -- The site's language the fields are filled in.
  language text NOT NULL CHECK (language ~ '^[a-z]{2,3}$'),
  -- In the language spoken (AI rule 9).
  transcript text CHECK (length(transcript) BETWEEN 1 AND 20000),
  spoken_language text CHECK (spoken_language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$'),
  proposal jsonb CHECK (hum_closeout_proposal_ok(proposal)),
  failed_reason text CHECK (failed_reason IN ('unreachable', 'malformed', 'ai_off',
                                              'recording_unavailable')),
  attempts integer NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  decided_by text,
  decided_by_name text,
  decided_at timestamptz,
  -- Set once, by a confirm, and never cleared.
  confirmed_at timestamptz,
  CHECK ((state = 'failed') = (failed_reason IS NOT NULL)),
  CHECK (state NOT IN ('drafting', 'failed') OR (proposal IS NULL AND transcript IS NULL
                                                 AND spoken_language IS NULL)),
  CHECK (state NOT IN ('ready', 'confirmed') OR (proposal IS NOT NULL AND transcript IS NOT NULL
                                                  AND spoken_language IS NOT NULL)),
  CHECK ((decided_at IS NULL) = (state NOT IN ('dismissed', 'confirmed'))
     AND (decided_at IS NULL) = (decided_by IS NULL)
     AND (decided_at IS NULL) = (decided_by_name IS NULL)),
  CHECK ((confirmed_at IS NOT NULL) = (state = 'confirmed')),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE INDEX closeout_draft_site_sync_idx ON closeout_draft (site_id, sync_seq);
CREATE INDEX closeout_draft_drafting_idx ON closeout_draft (updated_at) WHERE state = 'drafting';

-- Every writer: only Hum (`system:ai`) drafts, from a verified recording on
-- the work order, and moves a draft between drafting, ready and failed; only
-- a person dismisses one (drafting, ready or failed) or confirms a ready
-- one, stamped from the actor; both are final. Nothing changes on Closed or
-- Cancelled work, and nothing is removed.
CREATE FUNCTION hum_closeout_draft_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  m media%ROWTYPE;
  redraft boolean;
BEGIN
  IF NEW.deleted_at IS NOT NULL
     OR (TG_OP = 'UPDATE' AND NEW.site_id IS DISTINCT FROM OLD.site_id) THEN
    RAISE EXCEPTION 'work_order_closeout_draft_kept';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.id;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'work_order_closeout_draft_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.state IN ('dismissed', 'confirmed') THEN
    RAISE EXCEPTION 'work_order_closeout_draft_decided';
  END IF;

  IF actor LIKE 'system:%' THEN
    IF actor <> 'system:ai'
       OR NEW.state NOT IN ('drafting', 'ready', 'failed')
       OR (NEW.decided_by, NEW.decided_by_name, NEW.decided_at, NEW.confirmed_at)
          IS DISTINCT FROM (NULL::text, NULL::text, NULL::timestamptz, NULL::timestamptz) THEN
      RAISE EXCEPTION 'work_order_closeout_draft_kept';
    END IF;
    redraft := TG_OP = 'INSERT' OR (NEW.state = 'drafting' AND OLD.state IN ('drafting', 'failed'));
    IF TG_OP = 'UPDATE' AND NOT redraft
       AND NOT (OLD.state = 'drafting' AND NEW.state IN ('ready', 'failed')) THEN
      RAISE EXCEPTION 'work_order_closeout_draft_kept';
    END IF;
    IF redraft THEN
      IF NEW.state <> 'drafting' THEN
        RAISE EXCEPTION 'work_order_closeout_draft_kept';
      END IF;
      SELECT * INTO m FROM media WHERE id = NEW.source_media_id;
      IF NOT FOUND OR m.work_order_id IS DISTINCT FROM NEW.id OR m.kind <> 'recording'
         OR m.verified_at IS NULL OR m.deleted_at IS NOT NULL OR m.purged_at IS NOT NULL THEN
        RAISE EXCEPTION 'work_order_closeout_draft_invalid';
      END IF;
      NEW.source_digest := m.digest;
      NEW.language := (SELECT s.language FROM site s WHERE s.id = NEW.site_id);
      NEW.attempts := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE OLD.attempts + 1 END;
    ELSIF (NEW.source_media_id, NEW.source_digest, NEW.language, NEW.attempts)
          IS DISTINCT FROM (OLD.source_media_id, OLD.source_digest, OLD.language, OLD.attempts) THEN
      RAISE EXCEPTION 'work_order_closeout_draft_kept';
    END IF;
    RETURN NEW;
  END IF;

  -- A person decides.
  IF actor = '' OR actor LIKE 'request:%' THEN
    RAISE EXCEPTION 'work_order_closeout_draft_needs_person';
  END IF;
  IF TG_OP = 'INSERT'
     OR NOT ((NEW.state = 'dismissed' AND OLD.state IN ('drafting', 'ready', 'failed'))
             OR (NEW.state = 'confirmed' AND OLD.state = 'ready'))
     OR (NEW.source_media_id, NEW.source_digest, NEW.language, NEW.transcript,
         NEW.spoken_language, NEW.proposal, NEW.failed_reason, NEW.attempts)
        IS DISTINCT FROM (OLD.source_media_id, OLD.source_digest, OLD.language, OLD.transcript,
         OLD.spoken_language, OLD.proposal, OLD.failed_reason, OLD.attempts) THEN
    RAISE EXCEPTION 'work_order_closeout_draft_kept';
  END IF;
  NEW.decided_by := actor;
  NEW.decided_by_name := hum_actor_name(actor);
  NEW.decided_at := clock_timestamp();
  NEW.confirmed_at := CASE WHEN NEW.state = 'confirmed' THEN clock_timestamp() END;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_closeout_draft_rules BEFORE INSERT OR UPDATE ON closeout_draft
  FOR EACH ROW EXECUTE FUNCTION hum_closeout_draft_rules();
SELECT hum_attach_record_table('closeout_draft');

-- One decision on one drafted field (AI rule 6): confirmed as Hum drafted
-- it, edited (Hum's value and the saved one), or left out. Only ever added,
-- by the person who confirmed the draft in the same transaction.
CREATE TABLE closeout_ai_field (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  field text NOT NULL CHECK (field IN ('problem', 'cause', 'remedy', 'parts_used', 'follow_up')),
  decision text NOT NULL CHECK (decision IN ('confirmed', 'edited', 'dismissed')),
  ai_value jsonb NOT NULL,
  saved_value jsonb,
  decided_by_name text NOT NULL DEFAULT '',
  -- Confirmed in this technician's place (Q8), with why.
  decided_for uuid REFERENCES person (id),
  decided_for_name text,
  confirm_reason text CHECK (confirm_reason IN ('has_left', 'access_ended', 'other')),
  confirm_note text CHECK (hum_closeout_text_ok(confirm_note, 500)),
  -- The follow-up work order a kept follow-up made.
  follow_up_id uuid REFERENCES work_order (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  CHECK ((decision = 'dismissed') = (saved_value IS NULL)),
  CHECK ((decided_for IS NULL) = (confirm_reason IS NULL)),
  CHECK (confirm_note IS NULL OR confirm_reason IS NOT NULL),
  CHECK (follow_up_id IS NULL OR (field = 'follow_up' AND decision <> 'dismissed'))
);
CREATE INDEX closeout_ai_field_site_sync_idx ON closeout_ai_field (site_id, sync_seq);
CREATE INDEX closeout_ai_field_work_order_idx ON closeout_ai_field (work_order_id);

CREATE FUNCTION hum_closeout_ai_field_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  d closeout_draft%ROWTYPE;
BEGIN
  IF actor = '' OR actor LIKE 'system:%' OR actor LIKE 'request:%' THEN
    RAISE EXCEPTION 'work_order_closeout_draft_needs_person';
  END IF;
  SELECT * INTO d FROM closeout_draft WHERE id = NEW.work_order_id;
  IF NOT FOUND OR d.site_id <> NEW.site_id OR d.state <> 'confirmed'
     OR d.decided_by IS DISTINCT FROM actor THEN
    RAISE EXCEPTION 'work_order_closeout_draft_invalid';
  END IF;
  IF NEW.decided_for IS NOT NULL AND NEW.decided_for::text = actor THEN
    RAISE EXCEPTION 'work_order_closeout_confirm_for_invalid';
  END IF;
  NEW.decided_by_name := hum_actor_name(actor);
  NEW.decided_for_name := (SELECT p.name FROM person p WHERE p.id = NEW.decided_for);
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_closeout_ai_field_rules BEFORE INSERT ON closeout_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_closeout_ai_field_rules();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON closeout_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON closeout_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON closeout_ai_field
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
-- In the audit trail like any record's create, as the person who decided.
CREATE TRIGGER hum_closeout_ai_field_audit AFTER INSERT ON closeout_ai_field
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();

-- Whether Complete may go without the typed fields: the server says the
-- site drafts close-outs for this work order now, it has a live recording,
-- and no one dismissed its draft.
CREATE FUNCTION hum_closeout_draft_pending(w work_order) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('hum.closeout_draft_pending', true), '') = w.id::text
    AND EXISTS (
      SELECT 1 FROM media m
      WHERE m.work_order_id = w.id AND m.kind = 'recording' AND m.deleted_at IS NULL
        AND m.purged_at IS NULL AND m.missing_at IS NULL)
    AND NOT EXISTS (
      SELECT 1 FROM closeout_draft d WHERE d.id = w.id AND d.state = 'dismissed')
$$;

-- What Complete waits for (`closeOutMissing` in `@hum/session`, its
-- `complete`): Close's refusal, except that while a draft is pending only
-- the checklist and time worked hold it.
CREATE FUNCTION hum_closeout_complete_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  required text[] := ARRAY(SELECT jsonb_array_elements_text(
    hum_closeout_rules_at(w.site_id) -> w.work_type -> 'required'));
BEGIN
  IF NOT hum_closeout_draft_pending(w) THEN
    RETURN hum_closeout_refusal(w);
  END IF;
  IF 'checklist' = ANY (required) AND NOT hum_checklist_attached(w.id) THEN
    RETURN 'work_order_closeout_no_checklist';
  END IF;
  IF hum_checklist_blank_required(w.id)
     OR ('time' = ANY (required) AND NOT EXISTS (
           SELECT 1 FROM work_order_time t
           WHERE t.work_order_id = w.id AND t.kind IN ('start', 'manual'))) THEN
    RETURN 'work_order_closeout_incomplete';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION hum_work_order_closeout_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  refusal text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('complete', 'closed') THEN
    refusal := CASE NEW.status
      WHEN 'complete' THEN hum_closeout_complete_refusal(NEW)
      ELSE hum_closeout_refusal(NEW) END;
    IF refusal IS NOT NULL THEN
      RAISE EXCEPTION '%', refusal;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
