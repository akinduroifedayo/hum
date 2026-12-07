-- Keep the original reason for older readers. Only the deterministic
-- duplicate suggestion is generated here. An AI urgency reason is free text.
ALTER TABLE request_suggestion
  ADD COLUMN duplicate_reason_key text CHECK (duplicate_reason_key IN (
    'server.request-suggestions.duplicateReason.asset',
    'server.request-suggestions.duplicateReason.location')),
  ADD COLUMN duplicate_reason_terms text,
  ADD CONSTRAINT request_suggestion_duplicate_reason_message CHECK (
    (duplicate_reason_key IS NULL) = (duplicate_reason_terms IS NULL)
    AND (duplicate_reason_key IS NULL OR duplicate_reason IS NOT NULL));

-- The table lock remains held until the add-only guard is restored and the
-- migration commits. The old reason and original write attribution stay.
ALTER TABLE request_suggestion DISABLE TRIGGER hum_add_only_no_change;
WITH legacy AS (
  SELECT id, regexp_match(duplicate_reason,
    '^Same (asset|location)\. Both mention (.+)\.$') AS parts
  FROM request_suggestion WHERE created_by = 'system:ai'
)
UPDATE request_suggestion s
SET duplicate_reason_key = 'server.request-suggestions.duplicateReason.' || legacy.parts[1],
    duplicate_reason_terms = legacy.parts[2]
FROM legacy WHERE s.id = legacy.id AND legacy.parts IS NOT NULL;
ALTER TABLE request_suggestion ENABLE TRIGGER hum_add_only_no_change;
