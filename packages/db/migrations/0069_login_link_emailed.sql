-- Account email (#413, Foundation rule 1): when Hum last queued this login's
-- invite or reset link by email. Setting it writes its own audit entry, which
-- the person's Activity shows as `Invite emailed` or `Reset link emailed`
-- beside the `… link copied` entry of the link itself. Never the link or the
-- address: those stay in the sealed queued message.
ALTER TABLE login ADD COLUMN link_emailed_at timestamptz;
