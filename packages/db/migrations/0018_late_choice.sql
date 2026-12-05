ALTER TABLE sync_conflict
  ADD COLUMN late_choice jsonb,
  ADD CONSTRAINT sync_conflict_late_choice_shape CHECK (
    late_choice IS NULL OR (
      route = 'review_queue'
      AND jsonb_typeof(late_choice -> 'field') = 'string'
      AND late_choice ->> 'keep' IN ('device', 'server', 'corrected')
      AND late_choice ? 'value'
    ));
