CREATE TABLE relay_wake_receipt (
  install_id uuid NOT NULL REFERENCES relay_install(id),
  wake_id uuid NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (install_id, wake_id)
);
