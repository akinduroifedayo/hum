-- Stops of one machine that overlap are one interruption, whatever dates a
-- reader asks for (#1736). This finds the ones running in some dates, and the
-- ones joined to them, without reading a site's other stops.
CREATE INDEX asset_downtime_span_idx ON asset_downtime
  USING gist (tstzrange(stopped_at, restarted_at, '[]')) WHERE deleted_at IS NULL;
