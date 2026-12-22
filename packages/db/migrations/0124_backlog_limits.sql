ALTER TABLE site
  ADD COLUMN backlog_count_limit integer
    CONSTRAINT site_backlog_count_limit_valid
    CHECK (backlog_count_limit > 0),
  ADD COLUMN backlog_hours_limit numeric
    CONSTRAINT site_backlog_hours_limit_valid
    CHECK (backlog_hours_limit > 0
      AND backlog_hours_limit <= 99999999999999.9
      AND backlog_hours_limit = round(backlog_hours_limit, 1));
