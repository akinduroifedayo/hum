/**
 * SQL: the IDs of every stop in the same interruption as the ones `seed` picks.
 * Stops of one machine that overlap or touch are one interruption, as in
 * `stopImpact`, and a stop still running reaches as far as any later one. It
 * steps out from the stops it has to those that overlap them, so it reads no
 * machine and no stop that isn't joined to one of them (#1736).
 *
 * `seed` is a query giving `id, asset_id, stopped_at, restarted_at`.
 */
export const interruptionOf = (seed: string) =>
  // i18n-ignore: SQL syntax
  `WITH RECURSIVE joined AS (
     SELECT s.id, s.asset_id, s.stopped_at, s.restarted_at FROM (${seed}) s
     UNION
     SELECT n.* FROM joined j CROSS JOIN LATERAL (
       SELECT d.id, d.asset_id, d.stopped_at, d.restarted_at FROM asset_downtime d
       WHERE d.asset_id = j.asset_id AND d.deleted_at IS NULL
         AND tstzrange(d.stopped_at, d.restarted_at, '[]')
           && tstzrange(j.stopped_at, j.restarted_at, '[]')
       -- Keeps it one index lookup for each stop, never a scan of them all.
       OFFSET 0) n
   ) SELECT id FROM joined`;
