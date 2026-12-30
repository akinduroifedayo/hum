-- More of what Hum's AI proposes for an import, in the same set and the same
-- decisions: what a listed value means, which names are of which asset type,
-- and which column shows an asset's parent (#1495; Import rules 23 and 24).

-- The rules for asset types of one answer: an equipment word from Hum's own
-- list, the starter type's number, and the AI's reason. Never an asset's name.
ALTER TABLE import_proposal_set
  ADD COLUMN types jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(types) = 'array');

ALTER TABLE import_proposal_decision
  DROP CONSTRAINT import_proposal_decision_target_check,
  DROP CONSTRAINT import_proposal_decision_about_check,
  DROP CONSTRAINT import_proposal_decision_check,
  -- `f1s2c3v4` is the fourth value sent for a column, and `f1s2:pump` the rule
  -- for that word on a sheet's assets.
  ADD CONSTRAINT import_proposal_decision_target_check CHECK (
    target ~ '^f[1-9][0-9]*s[1-9][0-9]*(c[1-9][0-9]*(v[1-9][0-9]*)?|:[a-z0-9]+( [a-z0-9]+)*)?$'),
  ADD CONSTRAINT import_proposal_decision_about_check CHECK (
    about IN ('kinds', 'split', 'field', 'value', 'type', 'parents')),
  ADD CONSTRAINT import_proposal_decision_heading_check CHECK (
    (heading IS NOT NULL) = (about IN ('field', 'value', 'parents')));
