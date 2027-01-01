import { randomUUID } from "node:crypto";
import { withActor } from "@hum/db";
import {
  MACHINE_BATCH_MAX,
  MACHINE_REPLAY_MS,
  type MachineEvidence,
  type MachineEvidenceReason,
  type MachineHeartbeatReceipt,
  type MachineMapping,
  type MachinePeriodReceipt,
  type MachinePeriodRefused,
  type MachineReason,
  type MachineReceipt,
  type MachineReceipts,
  type MachineResult,
  type MachineSent,
  machinePeriodText,
  machineReasonText,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { heldAt, mayDo, personRoles } from "./access.ts";
import type { AgentCaller } from "./agents.ts";
import {
  arrivalOf,
  countedPart,
  inForceAt,
  type SetupHistory,
} from "./machine-coverage.ts";
import {
  AHEAD_MS,
  type Interpreted,
  interpret,
  readHeartbeat,
  readSent,
  type SentPeriod,
} from "./machine-mapping.ts";
import { setupOf } from "./machine-setup.ts";

/**
 * What a gateway sends with its integration's key (#1735). A delivery is one
 * transaction: whether the key may still send is settled under lock before
 * anything already saved is looked at, so a retry after access ends never
 * gets its earlier answer. It writes the machine tables and nothing else.
 */

export type MachineIngestError =
  | { error: "bad_request" | "not_found" | "feed_off" }
  | { error: "key_refused" | "person_access_ended" | "agent_read_only" };

interface SignalRow extends MachineMapping {
  id: string;
  name: string;
  mapping: number;
  mapping_id: string;
  approved: boolean;
  asset_in_use: boolean;
  /** When its newest valid event happened. */
  newest: Date | null;
}

interface FeedRow {
  state: string;
  heartbeat_seconds: number | null;
}

interface SavedRow {
  id: string;
  event_id: string;
  sent: MachineSent;
  received_at: Date;
  result: MachineResult;
  reason: MachineReason | null;
  mapping: number | null;
  unit: string | null;
  /** Null from before it was kept (#1737). */
  evidence: SavedEvidence | null;
  evidence_reason: MachineEvidenceReason | null;
  evidence_mapping: number | null;
  evidence_unit: string | null;
}
type SavedEvidence = Exclude<MachineEvidence, "unrecorded" | "test">;

/** What evidence an event is, and the mapping it was judged by. */
interface Judged {
  evidence: SavedEvidence;
  reason: MachineEvidenceReason | null;
  as: SignalRow | null;
}

class Refusal extends Error {
  readonly refused: MachineIngestError;
  constructor(error: MachineIngestError["error"]) {
    super(error);
    this.refused = { error };
  }
}

const refuse = (error: MachineIngestError["error"]): never => {
  throw new Refusal(error);
};

/** The events of a delivery's body, or null when it isn't one. */
function eventsOf(body: unknown): unknown[] | null {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return null;
  const { events, ...rest } = body as Record<string, unknown>;
  return Array.isArray(events) &&
    events.length > 0 &&
    events.length <= MACHINE_BATCH_MAX &&
    Object.keys(rest).length === 0
    ? events
    : null;
}

const SAME: (keyof MachineSent)[] = [
  "signal",
  "observed_at",
  "value",
  "unit",
  "quality",
];
const same = (a: MachineSent, b: MachineSent) =>
  SAME.every((field) => a[field] === b[field]);

/** Random IDs in order, so events of one delivery, received at one time, list as they were sent. */
const idsInOrder = (count: number): string[] =>
  Array.from({ length: count }, () => randomUUID()).sort();

/**
 * Whether this key may send to this feed now, held until the transaction ends:
 * revoking a key, ending access, changing a role and turning a feed off each
 * take these locks first.
 */
async function hold(
  client: PoolClient,
  { agentId, keyId }: AgentCaller,
  siteId: string,
  feedId: string,
): Promise<FeedRow> {
  await client.query(
    `SELECT 1 FROM person WHERE id = $1::uuid
       OR id = (SELECT acts_for_id FROM agent WHERE id = $1::uuid)
     ORDER BY id FOR SHARE`,
    [agentId],
  );
  const { rows } = await client.query<{
    integration: boolean;
    read_only: boolean;
    person_ended: boolean;
  }>(
    `SELECT a.kind = 'integration' AS integration, a.read_only_at IS NOT NULL AS read_only,
            coalesce(f.access_ended_at IS NOT NULL, false) AS person_ended
     FROM agent_key k JOIN agent a ON a.id = k.agent_id
     JOIN person p ON p.id = a.id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     LEFT JOIN person f ON f.id = a.acts_for_id
     WHERE k.id = $1 AND k.agent_id = $2 AND k.revoked_at IS NULL AND k.deleted_at IS NULL`,
    [keyId, agentId],
  );
  const [key] = rows;
  if (!key) return refuse("key_refused");
  if (key.person_ended) return refuse("person_access_ended");
  if (
    !key.integration ||
    !mayDo(
      heldAt(await personRoles(client, agentId), siteId),
      "readSiteRecords",
    )
  )
    return refuse("not_found");
  // One delivery to a feed at a time, so the same event sent twice at once is saved once.
  const feed = await client.query<FeedRow>(
    `SELECT f.state, f.heartbeat_seconds FROM machine_feed f
     JOIN site s ON s.id = f.site_id AND s.deleted_at IS NULL
     WHERE f.id = $1 AND f.site_id = $2 AND f.sender_id = $3 AND f.deleted_at IS NULL
     FOR NO KEY UPDATE OF f`,
    [feedId, siteId, agentId],
  );
  const [found] = feed.rows;
  if (!found) return refuse("not_found");
  if (key.read_only) return refuse("agent_read_only");
  return found;
}

/** That an event `e` is valid evidence. One from before #1737 counts as its sender was answered. */
export const VALID = `(e.evidence IN ('live', 'late') OR (e.evidence IS NULL AND e.result = 'accepted'))`;
/** The mapping whose evidence an event `e` is. */
export const EVIDENCE_MAPPING = "coalesce(e.evidence_mapping_id, e.mapping_id)";

/** The live signals of a feed among `names`, each with its current mapping. */
export async function signalsNamed(
  client: PoolClient,
  feedId: string,
  names: readonly string[],
): Promise<Map<string, SignalRow>> {
  const { rows } = await client.query<SignalRow>(
    `SELECT s.id, s.name, s.asset_id, s.meaning, s.measures, s.unit, s.words, s.mapping,
            m.id AS mapping_id, s.approved IS NOT DISTINCT FROM s.mapping AS approved,
            a.deleted_at IS NULL AND a.state <> 'retired' AS asset_in_use,
            (SELECT max(e.observed_at) FROM machine_mapping was CROSS JOIN LATERAL (
               SELECT e.observed_at FROM machine_event e
               WHERE ${EVIDENCE_MAPPING} = was.id AND ${VALID}
               ORDER BY e.observed_at DESC LIMIT 1) e
             WHERE was.signal_id = s.id) AS newest
     FROM machine_signal s JOIN asset a ON a.id = s.asset_id
     JOIN machine_mapping m ON m.signal_id = s.id AND m.number = s.mapping
     WHERE s.feed_id = $1 AND s.deleted_at IS NULL AND s.name = ANY($2::text[])`,
    [feedId, names],
  );
  return new Map(rows.map((row) => [row.name, row]));
}

/** One mapping a signal had before, as it was then, with its asset as it is now. */
async function mappingWas(
  client: PoolClient,
  signal: SignalRow,
  number: number,
): Promise<SignalRow> {
  const { rows } = await client.query<Partial<SignalRow>>(
    `SELECT m.id AS mapping_id, m.number AS mapping, m.asset_id, m.meaning, m.measures, m.unit, m.words,
            a.deleted_at IS NULL AND a.state <> 'retired' AS asset_in_use
     FROM machine_mapping m JOIN asset a ON a.id = m.asset_id
     WHERE m.signal_id = $1 AND m.number = $2`,
    [signal.id, number],
  );
  if (!rows[0]) throw new Error("machine_mapping_missing");
  return { ...signal, ...rows[0] };
}

/** What the sender is told of its event, read with the setup of when it came. */
const answerOf = (
  row: Pick<
    SavedRow,
    | "event_id"
    | "sent"
    | "received_at"
    | "result"
    | "reason"
    | "mapping"
    | "unit"
  >,
  repeated: boolean,
) => ({
  event_id: row.event_id,
  result: row.result,
  reason: row.reason,
  message:
    row.reason &&
    machineReasonText(row.reason, { sent: row.sent.unit, setUp: row.unit }),
  received_at: row.received_at.toISOString(),
  mapping: row.mapping,
  repeated,
});

/**
 * What evidence a saved event is. One from before it was kept is as its sender
 * was answered, and never live.
 */
export const evidenceOf = (
  row: Pick<SavedRow, "result" | "reason" | "evidence" | "evidence_reason">,
) =>
  row.evidence
    ? { evidence: row.evidence, evidence_reason: row.evidence_reason }
    : {
        evidence:
          row.result === "accepted" ? ("unrecorded" as const) : row.result,
        evidence_reason: row.reason,
      };

function receiptOf(row: SavedRow, repeated: boolean): MachineReceipt {
  const { evidence, evidence_reason } = evidenceOf(row);
  return {
    ...answerOf(row, repeated),
    evidence,
    evidence_reason,
    evidence_message:
      evidence_reason &&
      machineReasonText(evidence_reason, {
        sent: row.sent.unit,
        setUp: row.evidence ? row.evidence_unit : row.unit,
      }),
    evidence_mapping: row.evidence_mapping,
  };
}

const refusedOf = (
  event_id: string | null,
  reason: "event_invalid" | "event_id_reused" | "signal_not_approved",
): MachineReceipt => ({
  event_id,
  result: "refused",
  reason,
  message: machineReasonText(reason),
  received_at: null,
  mapping: null,
  repeated: false,
  evidence: null,
  evidence_reason: null,
  evidence_message: null,
  evidence_mapping: null,
});

/**
 * Judges events as evidence, one after another (#1737): each with the mapping
 * that was approved when it happened, whatever its sender is answered.
 */
function judging(client: PoolClient, setupNow: () => Promise<SetupHistory>) {
  const earlier = new Map<string, SignalRow>();
  let setup: SetupHistory | undefined;
  return async (
    sent: MachineSent,
    signal: SignalRow | undefined,
    receivedAt: Date,
    now: Pick<Interpreted, "result" | "reason" | "observedAt">,
  ): Promise<Judged> => {
    const judged = (
      evidence: SavedEvidence,
      reason: MachineEvidenceReason | null = null,
      as: SignalRow | null = null,
    ) => ({ evidence, reason, as });
    const received = receivedAt.getTime();
    const at = now.observedAt?.getTime();
    if (!signal) return judged("rejected", "unknown_signal");
    if (at === undefined) return judged("rejected", "time_invalid");
    if (at > received + AHEAD_MS) return judged("rejected", "time_ahead");
    if (at < received - MACHINE_REPLAY_MS)
      return judged("not_eligible", "time_too_old");
    // Read once, and not for a delivery with nothing new to judge.
    setup ??= await setupNow();
    const then = inForceAt(setup, signal.id, at);
    if (!then) return judged("not_eligible", "mapping_not_in_force");
    let as = signal;
    if (then.mapping !== signal.mapping) {
      const key = `${signal.id} ${then.mapping}`;
      as = earlier.get(key) ?? (await mappingWas(client, signal, then.mapping));
      earlier.set(key, as);
    }
    const { result, reason } =
      as === signal
        ? now
        : interpret(sent, as, { receivedAt, assetInUse: as.asset_in_use });
    if (result !== "accepted") return judged(result, reason, as);
    const evidence = arrivalOf({
      observed: at,
      received,
      current: then.until === Infinity,
      newest: signal.newest?.getTime() ?? null,
    });
    // The next one in this delivery comes after it.
    if (now.observedAt && !(signal.newest && signal.newest > now.observedAt))
      signal.newest = now.observedAt;
    return judged(evidence, null, as);
  };
}

/** Saves one test, read with the feed as it is set up now. It names no record. */
export async function saveTest(
  client: PoolClient,
  siteId: string,
  feedId: string,
  eventId: string,
  sent: MachineSent,
  signal: SignalRow | undefined,
  receivedAt: Date,
  id: string = randomUUID(),
): Promise<MachineReceipt> {
  const { result, reason } = interpret(sent, signal ?? null, {
    receivedAt,
    assetInUse: signal?.asset_in_use ?? false,
  });
  await client.query(
    `INSERT INTO machine_test (id, site_id, feed_id, sent, received_at, result, reason, mapping)
     SELECT $8, $1, $2, $3, $4, $5, $6, CASE WHEN $7::uuid IS NULL THEN NULL ELSE (
       SELECT jsonb_build_object('number', m.number, 'asset_id', m.asset_id, 'meaning', m.meaning,
                'measures', m.measures, 'unit', m.unit, 'words', m.words,
                'asset_code', coalesce(a.code, ''), 'asset_name', a.name)
       FROM machine_mapping m JOIN asset a ON a.id = m.asset_id WHERE m.id = $7::uuid) END`,
    [
      siteId,
      feedId,
      JSON.stringify(sent),
      receivedAt,
      result,
      reason,
      signal?.mapping_id ?? null,
      id,
    ],
  );
  return {
    ...answerOf(
      {
        event_id: eventId,
        sent,
        received_at: receivedAt,
        result,
        reason,
        mapping: signal?.mapping ?? null,
        unit: signal?.unit ?? null,
      },
      false,
    ),
    evidence: "test",
    evidence_reason: null,
    evidence_message: null,
    evidence_mapping: null,
  };
}

type HeartbeatAnswer = MachineHeartbeatReceipt["heartbeat"];

/** What a heartbeat shows, and the stretch it is part of when it counts. */
async function countHeartbeat(
  client: PoolClient,
  siteId: string,
  feedId: string,
  seconds: number | null,
  sentAt: Date,
  receivedAt: Date,
): Promise<HeartbeatAnswer> {
  if (seconds === null) return "not_expected";
  const ahead = sentAt.getTime() - receivedAt.getTime();
  if (ahead > AHEAD_MS) return "ahead";
  // One kept back during an outage doesn't show the sender is there now.
  if (-ahead > seconds * 1000) return "late";
  const at = ahead > 0 ? receivedAt : sentAt;
  // It is part of the time the feed was on that it was sent in, and no other.
  const { expected } = await setupOf(client, feedId, []);
  const within = expected.find(
    (s) => s.from <= at.getTime() && at.getTime() < s.until,
  );
  if (!within) return "not_expected";
  const until = within.until === Infinity ? null : new Date(within.until);
  const { rowCount } = await client.query(
    `UPDATE machine_heartbeat SET from_at = least(from_at, $2), until_at = greatest(until_at, $2),
       seconds = CASE WHEN $2 >= until_at THEN $3 ELSE seconds END
     WHERE feed_id = $1 AND until_at >= $2::timestamptz - interval '1 day'
       AND until_at + make_interval(secs => seconds) >= $2
       AND from_at - make_interval(secs => $3) <= $2
       AND from_at >= $4 AND ($5::timestamptz IS NULL OR from_at < $5)`,
    [feedId, at, seconds, new Date(within.from), until],
  );
  if (!rowCount)
    await client.query(
      `INSERT INTO machine_heartbeat (site_id, feed_id, from_at, until_at, seconds)
       VALUES ($1, $2, $3, $3, $4)`,
      [siteId, feedId, at, seconds],
    );
  return "counted";
}

/**
 * Takes a heartbeat once. Its sender's own time says which it is, so one sent
 * again changes nothing and answers as it first did, whenever it comes.
 */
async function saveHeartbeat(
  client: PoolClient,
  siteId: string,
  feedId: string,
  seconds: number | null,
  sentAt: Date,
  receivedAt: Date,
): Promise<Omit<MachineHeartbeatReceipt, "periods">> {
  const { rows } = await client.query<{
    answer: HeartbeatAnswer;
    received_at: Date;
  }>(
    `SELECT answer, received_at FROM machine_heartbeat_sent
     WHERE feed_id = $1 AND sent_at = $2`,
    [feedId, sentAt],
  );
  const [before] = rows;
  if (before)
    return {
      heartbeat: before.answer,
      received_at: before.received_at.toISOString(),
      repeated: true,
    };
  const heartbeat = await countHeartbeat(
    client,
    siteId,
    feedId,
    seconds,
    sentAt,
    receivedAt,
  );
  await client.query(
    `INSERT INTO machine_heartbeat_sent (feed_id, site_id, sent_at, received_at, answer)
     VALUES ($1, $2, $3, $4, $5)`,
    [feedId, siteId, sentAt, receivedAt, heartbeat],
  );
  await client.query("SELECT hum_prune_machine_heartbeats($1)", [feedId]);
  return { heartbeat, received_at: receivedAt.toISOString(), repeated: false };
}

/** Saves what the sender says of each period, each once. */
async function savePeriods(
  client: PoolClient,
  siteId: string,
  feedId: string,
  periods: { periodId: string | null; period: SentPeriod | null }[],
  receivedAt: Date,
): Promise<MachinePeriodReceipt[]> {
  if (periods.length === 0) return [];
  const { rows } = await client.query<{
    period_id: string;
    from_at: Date;
    until_at: Date;
    says: SentPeriod["says"];
    received_at: Date;
  }>(
    `SELECT period_id, from_at, until_at, says, received_at FROM machine_period
     WHERE feed_id = $1 AND period_id = ANY($2::text[])`,
    [feedId, periods.flatMap((p) => p.periodId ?? [])],
  );
  const saved = new Map(
    rows.map((r) => [
      r.period_id,
      {
        from: r.from_at,
        until: r.until_at,
        says: r.says,
        received: r.received_at,
      },
    ]),
  );
  // Events of a signal whose change waits for an Admin are refused, so until
  // then no period can have been sent in full (#1737).
  const waiting = await client.query(
    `SELECT 1 FROM machine_signal
     WHERE feed_id = $1 AND deleted_at IS NULL AND approved IS DISTINCT FROM mapping LIMIT 1`,
    [feedId],
  );
  const counts = (p: SentPeriod, received: Date) =>
    countedPart({
      from: p.from.getTime(),
      until: p.until.getTime(),
      says: p.says,
      received: received.getTime(),
    });
  const refused = (
    period_id: string | null,
    reason: MachinePeriodRefused,
  ): MachinePeriodReceipt => ({
    period_id,
    result: "refused",
    reason,
    message: machinePeriodText(reason),
    counts: null,
    received_at: null,
    repeated: false,
  });
  const receipts: MachinePeriodReceipt[] = [];
  for (const { periodId, period } of periods) {
    if (periodId === null || !period) {
      receipts.push(refused(periodId, "period_invalid"));
      continue;
    }
    const before = saved.get(periodId);
    if (
      before &&
      (before.from.getTime() !== period.from.getTime() ||
        before.until.getTime() !== period.until.getTime() ||
        before.says !== period.says)
    ) {
      receipts.push(refused(periodId, "period_id_reused"));
      continue;
    }
    const received = before?.received ?? receivedAt;
    if (!before && period.until.getTime() > receivedAt.getTime() + AHEAD_MS) {
      receipts.push(refused(periodId, "period_ahead"));
      continue;
    }
    const part = counts(period, received);
    if (!before && !part) {
      receipts.push(
        refused(
          periodId,
          period.from >= receivedAt ? "period_ahead" : "period_too_old",
        ),
      );
      continue;
    }
    if (!before && period.says === "sent" && waiting.rowCount) {
      receipts.push(refused(periodId, "signal_not_approved"));
      continue;
    }
    if (!before) {
      await client.query(
        `INSERT INTO machine_period (site_id, feed_id, period_id, from_at, until_at, says, received_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          siteId,
          feedId,
          periodId,
          period.from,
          period.until,
          period.says,
          receivedAt,
        ],
      );
      saved.set(periodId, { ...period, received: receivedAt });
    }
    receipts.push({
      period_id: periodId,
      result: "saved",
      reason: null,
      message: null,
      counts: part && {
        from: new Date(part.from).toISOString(),
        until: new Date(part.until).toISOString(),
      },
      received_at: received.toISOString(),
      repeated: before !== undefined,
    });
  }
  return receipts;
}

export function createMachineIngest({
  pool,
  now = () => new Date(),
}: {
  pool: Pool;
  now?: () => Date;
}) {
  /** One delivery, with the right to make it held until it is saved. */
  const delivery = <T>(
    caller: AgentCaller,
    siteId: string,
    feedId: string,
    take: (client: PoolClient, feed: FeedRow) => Promise<T>,
  ): Promise<T | MachineIngestError> =>
    withActor(pool, caller.agentId, async ({ client }) =>
      take(client, await hold(client, caller, siteId, feedId)),
    ).catch((error: unknown) => {
      if (error instanceof Refusal) return error.refused;
      throw error;
    });

  const events = (
    caller: AgentCaller,
    siteId: string,
    feedId: string,
    body: unknown,
    take: (
      client: PoolClient,
      feed: FeedRow,
      events: ReturnType<typeof readSent>[],
      signals: Map<string, SignalRow>,
      receivedAt: Date,
    ) => Promise<MachineReceipt[]>,
  ) =>
    delivery<MachineReceipts>(caller, siteId, feedId, async (client, feed) => {
      const raw = eventsOf(body);
      if (!raw) return refuse("bad_request");
      const read = raw.map(readSent);
      const signals = await signalsNamed(client, feedId, [
        ...new Set(read.flatMap((e) => (e.sent ? [e.sent.signal] : []))),
      ]);
      return { receipts: await take(client, feed, read, signals, now()) };
    });

  return {
    /** Saves what a turned-on feed sends, each event once. */
    live: (
      caller: AgentCaller,
      siteId: string,
      feedId: string,
      body: unknown,
    ) =>
      events(
        caller,
        siteId,
        feedId,
        body,
        async (client, feed, events, signals, receivedAt) => {
          if (feed.state !== "on") return refuse("feed_off");
          const earlier = await client.query<SavedRow>(
            `SELECT e.id, e.event_id, e.sent, e.received_at, e.result, e.reason,
                    m.number AS mapping, m.unit, e.evidence, e.evidence_reason,
                    v.number AS evidence_mapping, v.unit AS evidence_unit
             FROM machine_event e LEFT JOIN machine_mapping m ON m.id = e.mapping_id
             LEFT JOIN machine_mapping v ON v.id = e.evidence_mapping_id
             WHERE e.feed_id = $1 AND e.event_id = ANY($2::text[])`,
            [feedId, events.flatMap((e) => e.eventId ?? [])],
          );
          const saved = new Map(earlier.rows.map((row) => [row.event_id, row]));
          const rows: object[] = [];
          const again = new Map<
            string,
            { repeats: number; conflicts: number }
          >();
          const receipts: MachineReceipt[] = [];
          const ids = idsInOrder(events.length);
          const judge = judging(client, () =>
            setupOf(
              client,
              feedId,
              [...signals.values()].map((signal) => signal.id),
            ),
          );
          for (const { eventId, sent } of events) {
            if (!sent) {
              receipts.push(refusedOf(eventId, "event_invalid"));
              continue;
            }
            const before = saved.get(eventId);
            if (before) {
              const repeated = same(before.sent, sent);
              const counts = again.get(before.id) ?? {
                repeats: 0,
                conflicts: 0,
              };
              counts[repeated ? "repeats" : "conflicts"]++;
              again.set(before.id, counts);
              receipts.push(
                repeated
                  ? receiptOf(before, true)
                  : refusedOf(eventId, "event_id_reused"),
              );
              continue;
            }
            const signal = signals.get(sent.signal);
            if (signal && !signal.approved) {
              receipts.push(refusedOf(eventId, "signal_not_approved"));
              continue;
            }
            const { result, reason, observedAt } = interpret(
              sent,
              signal ?? null,
              { receivedAt, assetInUse: signal?.asset_in_use ?? false },
            );
            const judged = await judge(sent, signal, receivedAt, {
              result,
              reason,
              observedAt,
            });
            const id = ids.shift() ?? randomUUID();
            rows.push({
              id,
              event_id: eventId,
              sent,
              observed_at: observedAt,
              result,
              reason,
              signal_id: signal?.id ?? null,
              mapping_id: signal?.mapping_id ?? null,
              asset_id: signal?.asset_id ?? null,
              evidence: judged.evidence,
              evidence_reason: judged.reason,
              evidence_mapping_id: judged.as?.mapping_id ?? null,
            });
            const row: SavedRow = {
              id,
              event_id: eventId,
              sent,
              received_at: receivedAt,
              result,
              reason,
              mapping: signal?.mapping ?? null,
              unit: signal?.unit ?? null,
              evidence: judged.evidence,
              evidence_reason: judged.reason,
              evidence_mapping: judged.as?.mapping ?? null,
              evidence_unit: judged.as?.unit ?? null,
            };
            saved.set(eventId, row);
            receipts.push(receiptOf(row, false));
          }
          // All at once, in the order sent.
          if (rows.length > 0)
            await client.query(
              `INSERT INTO machine_event (id, site_id, feed_id, event_id, sent, observed_at,
                 received_at, result, reason, signal_id, mapping_id, asset_id,
                 evidence, evidence_reason, evidence_mapping_id)
               SELECT id, $1, $2, event_id, sent, observed_at, $3, result, reason, signal_id,
                 mapping_id, asset_id, evidence, evidence_reason, evidence_mapping_id
               FROM jsonb_to_recordset($4::jsonb) AS e(id uuid, event_id text, sent jsonb,
                 observed_at timestamptz, result text, reason text, signal_id uuid,
                 mapping_id uuid, asset_id uuid, evidence text, evidence_reason text,
                 evidence_mapping_id uuid)
               ORDER BY id`,
              [siteId, feedId, receivedAt, JSON.stringify(rows)],
            );
          for (const [id, { repeats, conflicts }] of again)
            await client.query(
              `INSERT INTO machine_event_repeat AS r (machine_event_id, repeats, conflicts, last_at)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (machine_event_id) DO UPDATE SET
                 repeats = r.repeats + excluded.repeats,
                 conflicts = r.conflicts + excluded.conflicts, last_at = excluded.last_at`,
              [id, repeats, conflicts, receivedAt],
            );
          return receipts;
        },
      ),

    /**
     * The sender is there, apart from anything a machine said (#1737). It may
     * also say that it has sent, or lost, all of a period. Hum never takes
     * silence, or a reconnect, for either.
     */
    heartbeat: (
      caller: AgentCaller,
      siteId: string,
      feedId: string,
      body: unknown,
    ) =>
      delivery<MachineHeartbeatReceipt>(
        caller,
        siteId,
        feedId,
        async (client, feed) => {
          const read = readHeartbeat(body);
          if (!read) return refuse("bad_request");
          if (feed.state !== "on") return refuse("feed_off");
          const receivedAt = now();
          return {
            ...(await saveHeartbeat(
              client,
              siteId,
              feedId,
              feed.heartbeat_seconds,
              read.sentAt,
              receivedAt,
            )),
            periods: await savePeriods(
              client,
              siteId,
              feedId,
              read.periods,
              receivedAt,
            ),
          };
        },
      ),

    /** The test address: nothing sent here is an event, whatever the feed's state. */
    test: (
      caller: AgentCaller,
      siteId: string,
      feedId: string,
      body: unknown,
    ) =>
      events(
        caller,
        siteId,
        feedId,
        body,
        async (client, _, events, signals, receivedAt) => {
          const receipts: MachineReceipt[] = [];
          const ids = idsInOrder(events.length);
          for (const { eventId, sent } of events)
            receipts.push(
              sent
                ? await saveTest(
                    client,
                    siteId,
                    feedId,
                    eventId,
                    sent,
                    signals.get(sent.signal),
                    receivedAt,
                    ids.shift(),
                  )
                : refusedOf(eventId, "event_invalid"),
            );
          await client.query("SELECT hum_prune_machine_tests($1)", [feedId]);
          return receipts;
        },
      ),
  };
}

export type MachineIngest = ReturnType<typeof createMachineIngest>;
