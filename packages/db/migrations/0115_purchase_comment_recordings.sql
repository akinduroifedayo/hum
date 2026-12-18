-- Purchase comments own their recordings directly. Work-order comments still
-- attach only photos, and the existing MIME/duration constraints still apply.
ALTER TABLE media
  DROP CONSTRAINT media_comment_photo,
  ADD CONSTRAINT media_comment_photo CHECK (
    comment_id IS NULL OR (
      request_id IS NULL AND (kind = 'photo' OR work_order_id IS NULL)
    )
  );
