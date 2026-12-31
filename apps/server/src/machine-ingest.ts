import { randomUUID } from "node:crypto";
import { withActor } from "@hum/db";
import {
  MACHINE_BATCH_MAX,
  type MachineMapping,
  type MachineReason,
  type MachineReceipt,
  type MachineReceipts,
  type MachineResult,
  type MachineSent,
  machineReasonText,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { heldAt, mayDo, personRoles } from "./access.ts";
import type { AgentCaller } from "./agents.ts";
import { interpret, readSent } from "./machine-mapping.ts";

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
): Promise<{ state: string }> {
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
  const feed = await client.query<{ state: string }>(
    `SELECT f.state FROM machine_feed f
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

/** The live signals of a feed among `names`, each with its current mapping. */
export async function signalsNamed(
  client: PoolClient,
  feedId: string,
  names: readonly string[],
): Promise<Map<string, SignalRow>> {
  const { rows } = await client.query<SignalRow>(
    `SELECT s.id, s.name, s.asset_id, s.meaning, s.measures, s.unit, s.words, s.mapping,
            m.id AS mapping_id, s.approved IS NOT DISTINCT FROM s.mapping AS approved,
            a.deleted_at IS NULL AND a.state <> 'retired' AS asset_in_use
     FROM machine_signal s JOIN asset a ON a.id = s.asset_id
     JOIN machine_mapping m ON m.signal_id = s.id AND m.number = s.mapping
     WHERE s.feed_id = $1 AND s.deleted_at IS NULL AND s.name = ANY($2::text[])`,
    [feedId, names],
  );
  return new Map(rows.map((row) => [row.name, row]));
}

const receiptOf = (row: SavedRow, repeated: boolean): MachineReceipt => ({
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
});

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
  return receiptOf(
    {
      id,
      event_id: eventId,
      sent,
      received_at: receivedAt,
      result,
      reason,
      mapping: signal?.mapping ?? null,
      unit: signal?.unit ?? null,
    },
    false,
  );
}

export function createMachineIngest({
  pool,
  now = () => new Date(),
}: {
  pool: Pool;
  now?: () => Date;
}) {
  function delivery(
    caller: AgentCaller,
    siteId: string,
    feedId: string,
    body: unknown,
    take: (
      client: PoolClient,
      feed: { state: string },
      events: ReturnType<typeof readSent>[],
      signals: Map<string, SignalRow>,
      receivedAt: Date,
    ) => Promise<MachineReceipt[]>,
  ): Promise<MachineReceipts | MachineIngestError> {
    return withActor(pool, caller.agentId, async ({ client }) => {
      const feed = await hold(client, caller, siteId, feedId);
      const raw = eventsOf(body);
      if (!raw) return refuse("bad_request");
      const events = raw.map(readSent);
      const signals = await signalsNamed(client, feedId, [
        ...new Set(events.flatMap((e) => (e.sent ? [e.sent.signal] : []))),
      ]);
      return { receipts: await take(client, feed, events, signals, now()) };
    }).catch((error: unknown) => {
      if (error instanceof Refusal) return error.refused;
      throw error;
    });
  }

  return {
    /** Saves what a turned-on feed sends, each event once. */
    live: (
      caller: AgentCaller,
      siteId: string,
      feedId: string,
      body: unknown,
    ) =>
      delivery(
        caller,
        siteId,
        feedId,
        body,
        async (client, feed, events, signals, receivedAt) => {
          if (feed.state !== "on") return refuse("feed_off");
          const { rows } = await client.query<SavedRow>(
            `SELECT e.id, e.event_id, e.sent, e.received_at, e.result, e.reason,
                    m.number AS mapping, m.unit
             FROM machine_event e LEFT JOIN machine_mapping m ON m.id = e.mapping_id
             WHERE e.feed_id = $1 AND e.event_id = ANY($2::text[])`,
            [feedId, events.flatMap((e) => e.eventId ?? [])],
          );
          const saved = new Map(rows.map((row) => [row.event_id, row]));
          const again = new Map<
            string,
            { repeats: number; conflicts: number }
          >();
          const receipts: MachineReceipt[] = [];
          const ids = idsInOrder(events.length);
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
            const id = ids.shift() ?? randomUUID();
            await client.query(
              `INSERT INTO machine_event (id, site_id, feed_id, event_id, sent, observed_at,
                 received_at, result, reason, signal_id, mapping_id, asset_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
              [
                id,
                siteId,
                feedId,
                eventId,
                JSON.stringify(sent),
                observedAt,
                receivedAt,
                result,
                reason,
                signal?.id ?? null,
                signal?.mapping_id ?? null,
                signal?.asset_id ?? null,
              ],
            );
            const row: SavedRow = {
              id,
              event_id: eventId,
              sent,
              received_at: receivedAt,
              result,
              reason,
              mapping: signal?.mapping ?? null,
              unit: signal?.unit ?? null,
            };
            saved.set(eventId, row);
            receipts.push(receiptOf(row, false));
          }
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

    /** The test address: nothing sent here is an event, whatever the feed's state. */
    test: (
      caller: AgentCaller,
      siteId: string,
      feedId: string,
      body: unknown,
    ) =>
      delivery(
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
