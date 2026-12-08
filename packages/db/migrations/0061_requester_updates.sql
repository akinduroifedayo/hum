-- Restricted pulls look up the decision and visible message events of a request.
CREATE INDEX hum_event_requester_updates ON hum_event (site_id, record_id, kind, created_at DESC, id DESC)
  WHERE kind IN ('request_decided', 'requester_message');
