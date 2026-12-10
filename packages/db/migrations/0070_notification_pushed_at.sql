-- Notifications rule 6 (#413): when the event that made this row, and pushed,
-- happened. The 2-minute join window is fixed from it: further events within
-- 2 minutes of it join the row, and the first one after starts a new row that
-- pushes again. It never moves; `first_event_at` can, when a late event older
-- than the push joins. Rows made before this column read `first_event_at`.
ALTER TABLE notification ADD COLUMN pushed_at timestamptz;
