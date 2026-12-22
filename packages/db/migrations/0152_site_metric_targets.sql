ALTER TABLE site
  ADD COLUMN downtime_target_hours numeric
    CONSTRAINT site_downtime_target_hours_valid
    CHECK (downtime_target_hours > 0
      AND downtime_target_hours <= 99999999.9
      AND downtime_target_hours = round(downtime_target_hours, 1)),
  ADD COLUMN time_to_repair_target_hours numeric
    CONSTRAINT site_time_to_repair_target_hours_valid
    CHECK (time_to_repair_target_hours > 0
      AND time_to_repair_target_hours <= 99999999.9
      AND time_to_repair_target_hours = round(time_to_repair_target_hours, 1)),
  ADD COLUMN time_between_stops_target_hours numeric
    CONSTRAINT site_time_between_stops_target_hours_valid
    CHECK (time_between_stops_target_hours > 0
      AND time_between_stops_target_hours <= 99999999.9
      AND time_between_stops_target_hours = round(time_between_stops_target_hours, 1)),
  ADD COLUMN cost_target_monthly numeric
    CONSTRAINT site_cost_target_monthly_valid
    CHECK (cost_target_monthly > 0
      AND cost_target_monthly < 100000000000
      AND cost_target_monthly = round(cost_target_monthly, 4));
