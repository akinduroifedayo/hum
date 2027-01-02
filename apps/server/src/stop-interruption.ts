import type { PoolClient } from "pg";

/**
 * SQL: the IDs of every stop in the same interruption as the ones `seed` picks.
 * Stops of one machine that overlap or touch are one interruption, as in
 * `stopImpact`, and a stop still running reaches as far as any later one. It
 * steps out from the stops it has to those that overlap them, so it reads no
 * machine and no stop that isn't joined to one of them (#1736).
 *
 * `seed` is a query giving `id, asset_id, stopped_at, restarted_at`. `instead`
 * is the ID of a stop it gives with other times than the row's own.
 */
export const interruptionOf = (seed: string, instead?: string) =>
  // i18n-ignore: SQL syntax
  `WITH RECURSIVE joined AS (
     SELECT s.id, s.asset_id, s.stopped_at, s.restarted_at FROM (${seed}) s
     UNION
     SELECT n.* FROM joined j CROSS JOIN LATERAL (
       SELECT d.id, d.asset_id, d.stopped_at, d.restarted_at FROM asset_downtime d
       WHERE d.asset_id = j.asset_id AND d.deleted_at IS NULL
         ${instead ? `AND d.id <> ${instead}` : ""}
         AND tstzrange(d.stopped_at, d.restarted_at, '[]')
           && tstzrange(j.stopped_at, j.restarted_at, '[]')
       -- Keeps it one index lookup for each stop, never a scan of them all.
       OFFSET 0) n
   ) SELECT id FROM joined`;

export interface FailureReceived {
  /** Where the answer came in the order Hum received things; null with none. */
  failed_received: bigint | null;
  /** The same for a Supervisor's correction of it. */
  failed_corrected: bigint | null;
  /** The reason that correction gave. */
  reason: string | null;
}

/**
 * In what order Hum received each stop's and account's answer on a failure,
 * and each correction of one. A report's answer keeps its place when the
 * report becomes a stop. A correction's is in the history alone, with the
 * reason it gave: the stop's own may be from a later change.
 */
export async function failuresReceived(
  client: PoolClient,
  ids: string[],
): Promise<Map<string, FailureReceived>> {
  const { rows } = await client.query<{
    id: string;
    received: string | null;
    corrected: string | null;
    reason: string | null;
  }>(
    `SELECT x.id, c.reason,
       greatest(c.seq, own.seq, shown.seq)::text AS received, c.seq::text AS corrected
     FROM unnest($1::uuid[]) x(id)
       LEFT JOIN asset_downtime d ON d.id = x.id
       CROSS JOIN LATERAL (SELECT hum_stop_shown(x.id, false) AS v) alone
       -- Its own answer, and a report's that the stop shows.
       CROSS JOIN LATERAL (SELECT max(s.seq) AS seq FROM hum_stop_said(x.id, false) s
         WHERE s.answer = 'failed'
           AND s.value = coalesce(to_jsonb(d.failed), alone.v -> 'failed')) own
       CROSS JOIN LATERAL (SELECT min(s.seq) AS seq FROM hum_stop_said(x.id) s
         WHERE s.answer = 'failed' AND s.stamp = d.answered -> 'failed') shown
       LEFT JOIN LATERAL (
         SELECT e.sync_seq, e.after_value ->> 'correction_reason' AS reason
         FROM audit_entry e
         WHERE e.table_name = 'asset_downtime' AND e.record_id = d.id
           AND d.answered #> '{failed,corrected}' = 'true'
           AND CASE WHEN d.failed_correction_version IS NOT NULL
             THEN e.after_value -> 'version' = to_jsonb(d.failed_correction_version)
             -- Before 0273 use the latest visible change to this answer.
             -- A later edit to the times alone must not replace its reason.
             ELSE e.after_value #> '{answered,failed}' = d.answered -> 'failed'
               AND (e.before_value #> '{answered,failed}' IS DISTINCT FROM e.after_value #> '{answered,failed}'
                 OR e.before_value -> 'failed' IS DISTINCT FROM e.after_value -> 'failed'
                 OR e.before_value ->> 'failed_evidence' IS DISTINCT FROM e.after_value ->> 'failed_evidence')
           END
         ORDER BY e.sync_seq DESC LIMIT 1
       ) ruling ON true
       LEFT JOIN LATERAL (
         SELECT coalesce(ruling.sync_seq, d.sync_seq) AS seq, ruling.reason) c
         ON d.answered -> 'failed' -> 'corrected' = 'true'`,
    [ids],
  );
  return new Map(
    rows.map(({ id, received, corrected, reason }) => [
      id,
      {
        failed_received: received === null ? null : BigInt(received),
        failed_corrected: corrected === null ? null : BigInt(corrected),
        reason,
      },
    ]),
  );
}
