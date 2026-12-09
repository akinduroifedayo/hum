-- Account email (#413, Foundation rule 1): when Hum last queued this login's
-- invite or reset link by email. Setting it writes its own audit entry, which
-- the person's Activity shows as `Invite emailed` or `Reset link emailed`
-- beside the `… link copied` entry of the link itself. Never the link or the
-- address: those stay in the sealed queued message.
ALTER TABLE login ADD COLUMN link_emailed_at timestamptz;

-- The hash of the link a queued account email carries, as `login.link_hash`
-- holds it, so just before sending the dispatcher can tell the email's link
-- is still the person's current one. A newer link of the same kind, issued
-- while this email was mid-send, makes a retry of it send nothing.
ALTER TABLE mail_queue ADD COLUMN link_hash text CHECK (link_hash ~ '^[0-9a-f]{64}$');
