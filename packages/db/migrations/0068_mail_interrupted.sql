-- A send claimed for SMTP whose process died before the reply (#705). The
-- dispatcher marks it after the claim's lease and queues it again.
-- `may_have_left` records that the server might have accepted an earlier
-- attempt: one interrupted this way, or one that failed without proof of
-- refusal (a timeout, a dropped connection, no reply). A later attempt
-- replaces the failure reason but never clears the flag, so turning mail off
-- never calls such an email Not sent.
ALTER TABLE mail_delivery
  DROP CONSTRAINT mail_delivery_failure_reason_check,
  ADD CONSTRAINT mail_delivery_failure_reason_check CHECK (
    failure_reason IN ('connect', 'timeout', 'starttls', 'tls', 'certificate', 'sign_in', 'sender', 'send', 'interrupted')
  ),
  ADD COLUMN may_have_left boolean NOT NULL DEFAULT false;
