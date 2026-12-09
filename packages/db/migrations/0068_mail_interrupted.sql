-- A send claimed for SMTP whose process died before the reply (#705). The
-- dispatcher marks it after the claim's lease and queues it again.
ALTER TABLE mail_delivery
  DROP CONSTRAINT mail_delivery_failure_reason_check,
  ADD CONSTRAINT mail_delivery_failure_reason_check CHECK (
    failure_reason IN ('connect', 'timeout', 'starttls', 'tls', 'certificate', 'sign_in', 'sender', 'send', 'interrupted')
  );
