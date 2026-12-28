-- Part of the batch history in a full export. Staging handles never leave the server.
ALTER TABLE import_batch ADD COLUMN attachments jsonb
  CHECK (jsonb_typeof(attachments) = 'object');
