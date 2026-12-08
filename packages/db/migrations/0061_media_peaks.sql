-- A recording's waveform (#282, DESIGN.md › Recording waveform).
--
-- media.peaks holds 48 amplitude values between 0 and 1, taken on the phone
-- while recording and sent up with the recording's details. They hold no
-- words, but they follow AI rule 9 like the recording: pull never sends them
-- (the registry hides the column), and only `GET /api/media/:id/peaks`
-- answers them, to the people who may play the recording. A photo, a web
-- upload and a recording made before this have none.
--
-- They are set once, like duration_ms, and go when the recording goes: a
-- purge (an Admin's delete or the retention sweep) clears them in the same
-- update.

CREATE FUNCTION hum_media_peaks_valid(peaks jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_typeof(peaks) = 'array'
     AND jsonb_array_length(peaks) = 48
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(peaks) AS e(value)
       WHERE jsonb_typeof(e.value) <> 'number'
          OR (e.value #>> '{}')::numeric NOT BETWEEN 0 AND 1)
$$;

ALTER TABLE media ADD COLUMN peaks jsonb;
ALTER TABLE media ADD CONSTRAINT media_peaks CHECK (
  peaks IS NULL OR (kind = 'recording' AND hum_media_peaks_valid(peaks)));

-- Runs after hum_a_media_rules, which already refuses every other change to
-- a purged file.
CREATE FUNCTION hum_media_peaks_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.purged_at IS NOT NULL THEN
    NEW.peaks := NULL;
  ELSIF NEW.peaks IS DISTINCT FROM OLD.peaks THEN
    RAISE EXCEPTION 'media_fixed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_media_peaks_rules BEFORE UPDATE ON media
  FOR EACH ROW EXECUTE FUNCTION hum_media_peaks_rules();

-- As 0026, with one change: the audit trail keeps forever, so a recording's
-- peaks never reach it; they go with the recording.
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
    ELSE ARRAY[]::text[]
  END
$$;
