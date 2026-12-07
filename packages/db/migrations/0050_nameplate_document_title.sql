-- Older keeps and custom uploads used exactly the same document-create
-- request. A title, filename or main-photo selection cannot prove authorship.
ALTER TABLE document ADD COLUMN title_message_key text CHECK (
  title_message_key IS NULL OR (title_message_key = 'session.records.nameplatePhoto'
    AND asset_id IS NOT NULL AND kind = 'technical'
    AND title IS NOT DISTINCT FROM 'Nameplate photo'));

CREATE FUNCTION hum_document_retitled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.title_message_key := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_document_retitled BEFORE UPDATE OF title ON document
  FOR EACH ROW EXECUTE FUNCTION hum_document_retitled();
