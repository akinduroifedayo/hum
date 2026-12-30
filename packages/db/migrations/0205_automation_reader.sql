-- The server runs automation rules from here on (#1504). An event that
-- committed before this gets no row to read, so it runs no rule.
SELECT hum_add_event_reader('automation_rules');
