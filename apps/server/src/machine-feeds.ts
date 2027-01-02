import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AssetMachineSignals,
  MACHINE_COVERAGE_MAX_MS,
  MACHINE_HEARTBEAT_MAX,
  MACHINE_HEARTBEAT_MIN,
  type MachineArrival,
  type MachineCoverage,
  type MachineEventPage,
  type MachineEventView,
  type MachineFeedCreate,
  type MachineFeedError,
  type MachineFeedState,
  type MachineFeeds,
  type MachineFeedView,
  type MachineInvalid,
  type MachineMapping,
  type MachineReadWith,
  type MachineReason,
  type MachineResult,
  type MachineSender,
  type MachineSenders,
  type MachineSent,
  type MachineSignalCreate,
  type MachineSignalEdit,
  type MachineSignalView,
  type MachineTests,
  type MachineTestView,
  type MachineTurn,
  machineNameProblem,
  mappingProblem,
  tidyMapping,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldAt,
  holdRoles,
  mayDo,
  personRoles,
  rolesAt,
  rolesOf,
  siteVisibleTo,
} from "./access.ts";
import { type Beats, coverageOf, type Period } from "./machine-coverage.ts";
import {
  EVIDENCE_MAPPING,
  evidenceOf,
  saveTest,
  signalsNamed,
  VALID,
} from "./machine-ingest.ts";
import { AHEAD_MS, readingOf, readSent, timeOf } from "./machine-mapping.ts";
import { setupOf } from "./machine-setup.ts";
import { decodeCursor, encodeCursor } from "./notification-inbox.ts";

/**
 * Settings › Machine feeds (#1735): what a site's Admin sets up, tests and
 * turns on, and what they and the machine's readers then see. Each change
 * holds the feed's row, as a delivery does.
 */

type Db = Pool | PoolClient;

interface FeedRow extends RecordFields {
  site_id: string;
  name: string;
  sender_id: string;
  state: MachineFeedState;
  state_since: Date;
  heartbeat_seconds: number | null;
}
interface SignalRow extends RecordFields, MachineMapping {
  feed_id: string;
  name: string;
  mapping: number;
  approved: number | null;
}
interface EventRow {
  id: string;
  event_id: string;
  sent: MachineSent;
  observed_at: Date | null;
  received_at: Date;
  result: MachineResult;
  evidence: Exclude<MachineEventView["evidence"], "unrecorded"> | null;
  evidence_reason: MachineEventView["evidence_reason"];
  original_with: MachineReadWith | null;
  original_asset: MachineEventView["asset"];
  reason: MachineReason | null;
  read_with: MachineReadWith | null;
  asset: MachineEventView["asset"];
  times_sent: number;
  conflicts: number;
}
type LastGood = {
  sent: MachineSent;
  observed_at: string;
  evidence: MachineArrival | null;
  read_with: MachineMapping & { number: number };
};

class Refusal extends Error {
  readonly refused: MachineFeedError;
  constructor(refused: MachineFeedError) {
    super(refused.error);
    this.refused = refused;
  }
}
const refuse = (refused: MachineFeedError): never => {
  throw new Refusal(refused);
};
const invalid = (problem: MachineInvalid | null) => {
  if (problem) refuse({ error: "invalid", ...problem });
};
async function answered<T>(
  run: () => Promise<T>,
): Promise<T | MachineFeedError> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refusal) return error.refused;
    throw error;
  }
}

/** A mapping `m` as an event keeps it. */
const mappingFrom = (m: "m" | "o") => `jsonb_build_object(
  'asset_id', ${m}.asset_id, 'meaning', ${m}.meaning, 'measures', ${m}.measures,
  'unit', ${m}.unit, 'words', ${m}.words, 'number', ${m}.number,
  'created_at', ${m}.created_at)`;
const MAPPING = mappingFrom("m");

/**
 * The latest valid event `e` of a signal `s`, by when it happened, read with
 * the mapping `m` of its evidence, among the mappings `where` names. Each
 * mapping's latest is one look at an index. Of two at one moment it is the same
 * one whichever came first.
 */
const lastGood = (where: string, events = "true") => `LEFT JOIN LATERAL (
    SELECT jsonb_build_object('sent', e.sent, 'observed_at', e.observed_at,
      'evidence', e.evidence, 'read_with', ${MAPPING}) AS good
    FROM machine_mapping m CROSS JOIN LATERAL (
      SELECT e.sent, e.observed_at, e.evidence, e.event_id FROM machine_event e
      WHERE ${EVIDENCE_MAPPING} = m.id AND ${VALID} AND ${events}
      ORDER BY e.observed_at DESC, e.event_id COLLATE "C" DESC LIMIT 1) e
    WHERE m.signal_id = s.id AND m.asset_id = s.asset_id AND ${where}
    ORDER BY e.observed_at DESC, e.event_id COLLATE "C" DESC LIMIT 1) last ON true`;

function goodOf(good: LastGood | null): MachineSignalView["last_good"] {
  const reading =
    good && readingOf("accepted", null, good.sent, good.read_with);
  return good && reading
    ? { reading, observed_at: new Date(good.observed_at).toISOString() }
    : null;
}

async function access(
  db: Db,
  actorId: string,
  siteId: string,
): Promise<HeldRoles> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [actorId, siteId],
  );
  if (!rowCount) return refuse({ error: "not_found" });
  const held = heldAt(await personRoles(db, actorId), siteId);
  return mayDo(held, "setUpMachineFeeds")
    ? held
    : refuse({ error: "role_refused" });
}

/** The integrations that hold a role here, so could send. */
async function sendersAt(db: Db, siteId: string): Promise<MachineSender[]> {
  const { rows } = await db.query<MachineSender>(
    `SELECT p.id, p.name, ARRAY(SELECT k.last_four FROM agent_key k
              WHERE k.agent_id = p.id AND k.revoked_at IS NULL AND k.deleted_at IS NULL
              ORDER BY k.created_at, k.id) AS keys
     FROM agent a
     JOIN person p ON p.id = a.id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     JOIN site s ON s.organisation_id = a.organisation_id
     WHERE s.id = $1 AND a.kind = 'integration'
     ORDER BY lower(p.name), p.id`,
    [siteId],
  );
  const roles = await rolesOf(
    db,
    rows.map((r) => r.id),
  );
  return rows.filter(({ id }) => {
    const person = roles.get(id);
    return person && mayDo(heldAt(person, siteId), "readSiteRecords");
  });
}

async function viewsOf(
  db: Db,
  siteId: string,
  feedId: string | null,
): Promise<MachineFeedView[]> {
  const feeds = await db.query<
    FeedRow & {
      state_by_name: string | null;
      sender_name: string;
      read_only: boolean;
      off: boolean;
      keys: string[];
    }
  >(
    `SELECT f.*, by.name AS state_by_name, p.name AS sender_name,
            a.read_only_at IS NOT NULL AS read_only,
            coalesce(acts.access_ended_at IS NOT NULL, false) AS off,
            ARRAY(SELECT k.last_four FROM agent_key k
                  WHERE k.agent_id = a.id AND k.revoked_at IS NULL AND k.deleted_at IS NULL
                  ORDER BY k.created_at, k.id) AS keys
     FROM machine_feed f JOIN agent a ON a.id = f.sender_id JOIN person p ON p.id = a.id
     LEFT JOIN person acts ON acts.id = a.acts_for_id
     LEFT JOIN person by ON by.id = f.state_by
     WHERE f.site_id = $1 AND f.deleted_at IS NULL AND ($2::uuid IS NULL OR f.id = $2)
     ORDER BY lower(f.name), f.id`,
    [siteId, feedId],
  );
  const signals = await db.query<
    SignalRow & {
      asset_code: string;
      asset_name: string;
      good: LastGood | null;
    }
  >(
    `SELECT s.*, coalesce(a.code, '') AS asset_code, a.name AS asset_name, last.good
     FROM machine_signal s JOIN asset a ON a.id = s.asset_id
     ${lastGood("m.number = s.mapping")}
     WHERE s.feed_id = ANY($1::uuid[]) AND s.deleted_at IS NULL
     ORDER BY s.created_at, s.id`,
    [feeds.rows.map((f) => f.id)],
  );
  const roles = await rolesOf(
    db,
    feeds.rows.map((f) => f.sender_id),
  );
  return feeds.rows.map((f) => {
    const person = roles.get(f.sender_id);
    const reaches =
      !f.off &&
      person !== undefined &&
      mayDo(heldAt(person, siteId), "readSiteRecords");
    return {
      id: f.id,
      name: f.name,
      version: f.version,
      state: f.state,
      state_since: f.state_since.toISOString(),
      state_by: f.state_by_name,
      sender: {
        id: f.sender_id,
        name: f.sender_name,
        keys: f.keys,
        problem: !reaches
          ? "no_access"
          : f.keys.length === 0
            ? "no_key"
            : f.read_only
              ? "read_only"
              : null,
      },
      signals: signals.rows
        .filter((s) => s.feed_id === f.id)
        .map((s) => ({
          id: s.id,
          name: s.name,
          ...tidyMapping(s),
          asset_code: s.asset_code,
          asset_name: s.asset_name,
          mapping: s.mapping,
          approved: s.approved === s.mapping,
          last_good: goodOf(s.good),
        })),
    };
  });
}

async function viewOf(db: Db, siteId: string, feedId: string) {
  const [view] = await viewsOf(db, siteId, feedId);
  return view ?? refuse({ error: "not_found" });
}

const EVENT = `SELECT e.id, e.event_id, e.sent, e.observed_at, e.received_at, e.result,
    e.reason, e.evidence, e.evidence_reason,
    CASE WHEN m.id IS NULL THEN NULL ELSE ${MAPPING} END AS read_with,
    CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', a.id, 'code', coalesce(a.code, ''), 'name', a.name) END AS asset,
    CASE WHEN o.id IS NULL THEN NULL ELSE ${mappingFrom("o")} END AS original_with,
    CASE WHEN b.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', b.id, 'code', coalesce(b.code, ''), 'name', b.name) END AS original_asset,
    1 + coalesce(r.repeats, 0) AS times_sent, coalesce(r.conflicts, 0) AS conflicts
  FROM machine_event e
  LEFT JOIN machine_mapping m ON m.id = e.mapping_id
  LEFT JOIN asset a ON a.id = e.asset_id
  LEFT JOIN machine_mapping o ON o.id = e.evidence_mapping_id
  LEFT JOIN asset b ON b.id = o.asset_id
  LEFT JOIN machine_event_repeat r ON r.machine_event_id = e.id`;

const readWithOf = (read: MachineReadWith): MachineReadWith => ({
  ...tidyMapping(read),
  number: read.number,
  created_at: new Date(read.created_at).toISOString(),
});

/** An event as its evidence was read. */
function originalOf({
  sent,
  evidence,
  evidence_reason,
  original_with: read_with,
  original_asset: asset,
}: EventRow): MachineEventView["original"] {
  if (!read_with || !asset || !evidence) return null;
  const valid = evidence === "live" || evidence === "late";
  return {
    read_with: readWithOf(read_with),
    asset,
    reading:
      valid || evidence === "held"
        ? readingOf(
            valid ? "accepted" : "held",
            evidence_reason as MachineReason | null,
            sent,
            read_with,
          )
        : null,
  };
}

const eventOf = (row: EventRow): MachineEventView => ({
  id: row.id,
  event_id: row.event_id,
  sent: row.sent,
  observed_at: row.observed_at?.toISOString() ?? null,
  received_at: row.received_at.toISOString(),
  result: row.result,
  reason: row.reason,
  read_with: row.read_with && readWithOf(row.read_with),
  asset: row.asset,
  reading: readingOf(row.result, row.reason, row.sent, row.read_with),
  ...evidenceOf(row),
  original: originalOf(row),
  times_sent: row.times_sent,
  conflicts: row.conflicts,
});

const PAGE = 50;
const TESTS_SHOWN = 50;
/** The window a coverage read answers when none is asked for. */
const COVERAGE_MS = 86_400_000;

async function testsOf(db: Db, siteId: string, feedId: string) {
  const { rows } = await db.query<{
    id: string;
    sent: MachineSent;
    received_at: Date;
    result: MachineResult;
    reason: MachineReason | null;
    mapping: NonNullable<MachineTestView["read_with"]> | null;
  }>(
    `SELECT id, sent, received_at, result, reason, mapping FROM machine_test
     WHERE feed_id = $1 AND site_id = $2 AND received_at > now() - interval '7 days'
     ORDER BY received_at DESC, id DESC LIMIT ${TESTS_SHOWN}`,
    [feedId, siteId],
  );
  return rows.map(
    ({ mapping, received_at, ...row }): MachineTestView => ({
      ...row,
      evidence: "test",
      received_at: received_at.toISOString(),
      observed_at: timeOf(row.sent.observed_at)?.toISOString() ?? null,
      read_with: mapping,
      reading: readingOf(row.result, row.reason, row.sent, mapping),
    }),
  );
}

const iso = (at: number) => new Date(at).toISOString();

/** What is known of a feed between two times, read at one moment. */
async function coverageAt(
  db: PoolClient,
  siteId: string,
  feedId: string,
  window: { from: Date; until: Date },
  now: Date,
): Promise<MachineCoverage> {
  const feed = await viewOf(db, siteId, feedId);
  const setup = await setupOf(
    db,
    feedId,
    feed.signals.map(({ id }) => id),
  );
  const span = [feedId, window.from, window.until];
  const beats = await db.query<{
    from_at: Date;
    until_at: Date;
    seconds: number;
  }>(
    `SELECT from_at, until_at, seconds FROM machine_heartbeat
     WHERE feed_id = $1 AND until_at >= least($2::timestamptz, (
       SELECT max(until_at) FROM machine_heartbeat WHERE feed_id = $1 AND until_at < $2))`,
    span.slice(0, 2),
  );
  const periods = await db.query<{
    from_at: Date;
    until_at: Date;
    says: Period["says"];
    received_at: Date;
  }>(
    `SELECT from_at, until_at, says, received_at FROM machine_period
     WHERE feed_id = $1 AND until_at > $2 AND from_at < $3`,
    span,
  );
  // A rejection such as unknown_signal can mask a bad clock. Keep the
  // two indexed ranges disjoint even when both times fall in the window.
  const latest = "received_at + $4 * interval '1 millisecond'";
  const counted = await db.query<{
    evidence: keyof MachineCoverage["events"];
    n: string;
  }>(
    `SELECT coalesce(evidence, CASE result WHEN 'accepted' THEN 'unrecorded' ELSE result END) AS evidence,
            count(*) AS n
     FROM (SELECT result, evidence FROM machine_event
           WHERE feed_id = $1 AND observed_at >= $2 AND observed_at < $3
             AND observed_at <= ${latest}
           UNION ALL
           SELECT result, evidence FROM machine_event
           WHERE feed_id = $1 AND received_at >= $2 AND received_at < $3
             AND (observed_at IS NULL OR observed_at > ${latest})) e
     GROUP BY 1`,
    [...span, AHEAD_MS],
  );
  // Scope lastGood to the machine assigned just before the exclusive end.
  // Settings and the asset page use the signal's current machine.
  const goods = await db.query<{ id: string; good: LastGood | null }>(
    `SELECT s.id, last.good FROM (
       SELECT signal.id, (SELECT m.asset_id FROM machine_mapping m
                          WHERE m.signal_id = signal.id AND m.created_at < $2
                          ORDER BY m.number DESC LIMIT 1) AS asset_id
       FROM machine_signal signal
       WHERE signal.feed_id = $1 AND signal.deleted_at IS NULL
     ) s
     ${lastGood("true", "e.evidence IS NOT NULL AND e.observed_at < $2")}`,
    [feedId, window.until],
  );
  const facts = await db.query<{
    heartbeat_seconds: number | null;
    last_heartbeat_at: Date | null;
    last_received_at: Date | null;
  }>(
    `SELECT f.heartbeat_seconds,
            (SELECT max(until_at) FROM machine_heartbeat WHERE feed_id = f.id) AS last_heartbeat_at,
            (SELECT max(received_at) FROM machine_event WHERE feed_id = f.id) AS last_received_at
     FROM machine_feed f WHERE f.id = $1`,
    [feedId],
  );
  const known = coverageOf({
    window: { from: window.from.getTime(), until: window.until.getTime() },
    now: now.getTime(),
    on: setup.on,
    expected: setup.expected,
    beats: beats.rows.map(
      (b): Beats => ({
        from: b.from_at.getTime(),
        until: b.until_at.getTime(),
        seconds: b.seconds,
      }),
    ),
    periods: periods.rows.map(
      (p): Period => ({
        from: p.from_at.getTime(),
        until: p.until_at.getTime(),
        says: p.says,
        received: p.received_at.getTime(),
      }),
    ),
  });
  const events = {
    live: 0,
    late: 0,
    unrecorded: 0,
    held: 0,
    rejected: 0,
    not_eligible: 0,
  };
  for (const { evidence, n } of counted.rows) events[evidence] = Number(n);
  const signals = feed.signals.map(({ id, name }) => {
    const good = goods.rows.find((row) => row.id === id)?.good ?? null;
    const last = goodOf(good);
    return {
      signal_id: id,
      name,
      in_force: (setup.inForce.get(id) ?? [])
        .filter(
          (s) =>
            s.until > window.from.getTime() && s.from < window.until.getTime(),
        )
        .map((s) => ({
          mapping: s.mapping,
          from: iso(s.from),
          until: s.until === Infinity ? null : iso(s.until),
        })),
      last_valid:
        good?.evidence && last
          ? {
              ...last,
              evidence: good.evidence,
              mapping: good.read_with.number,
            }
          : null,
    };
  });
  const [fact] = facts.rows;
  return {
    from: window.from.toISOString(),
    until: window.until.toISOString(),
    as_of: now.toISOString(),
    health: {
      // Nothing its sender sends can arrive, however lately it did.
      state:
        known.health === "connected" && feed.sender.problem
          ? "missing"
          : known.health,
      heartbeat_seconds: fact?.heartbeat_seconds ?? null,
      last_heartbeat_at: fact?.last_heartbeat_at?.toISOString() ?? null,
      last_received_at: fact?.last_received_at?.toISOString() ?? null,
    },
    covered: known.covered.map(({ from, until }) => ({
      from: iso(from),
      until: iso(until),
    })),
    gaps: known.gaps.map(({ from, until, cause, canFill }) => ({
      from: iso(from),
      until: until === null ? null : iso(until),
      cause,
      can_fill: canFill,
    })),
    waiting_from: known.waitingFrom === null ? null : iso(known.waitingFrom),
    reconnects: known.reconnects.map(({ lostAt, at }) => ({
      lost_at: iso(lostAt),
      at: iso(at),
    })),
    events,
    signals,
    last_valid_at:
      signals
        .flatMap((s) => s.last_valid?.observed_at ?? [])
        .sort()
        .at(-1) ?? null,
  };
}

export function createMachineFeeds({
  pool,
  now = () => new Date(),
}: {
  pool: Pool;
  now?: () => Date;
}) {
  /** Reads as an Admin of the site. */
  const reading = <T>(
    actorId: string,
    siteId: string,
    read: (db: Db) => Promise<T>,
  ) =>
    answered(async () => {
      await access(pool, actorId, siteId);
      return read(pool);
    });

  /** One change as an Admin whose role is held until it is saved. */
  const change = <T>(
    actorId: string,
    siteId: string,
    save: (tx: ActorTx) => Promise<T>,
  ) =>
    answered(() =>
      withActor(pool, actorId, async (tx) => {
        await holdRoles(tx.client, actorId);
        await actAs(
          tx,
          await access(tx.client, actorId, siteId),
          "setUpMachineFeeds",
        );
        return save(tx);
      }),
    );

  /** The feed, held so nothing arrives or changes in it meanwhile. */
  async function held(
    client: PoolClient,
    siteId: string,
    feedId: string,
  ): Promise<FeedRow> {
    const { rows } = await client.query<FeedRow>(
      `SELECT * FROM machine_feed WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL
       FOR NO KEY UPDATE`,
      [feedId, siteId],
    );
    return rows[0] ?? refuse({ error: "not_found" });
  }

  async function signalsOf(client: PoolClient, feedId: string) {
    const { rows } = await client.query<SignalRow>(
      "SELECT * FROM machine_signal WHERE feed_id = $1 ORDER BY created_at, id",
      [feedId],
    );
    return rows;
  }

  /**
   * The feed's signals, once each is known to be as the Admin saw it. Call it
   * with the feed `held()`: each change to a signal holds the feed too.
   */
  async function signalsAsSeen(
    client: PoolClient,
    feedId: string,
    body: Pick<MachineTurn, "signals">,
  ) {
    const live = (await signalsOf(client, feedId)).filter((s) => !s.deleted_at);
    const seen = new Map(
      body.signals.map((s) => [s.id.toLowerCase(), s.mapping]),
    );
    return seen.size === live.length &&
      live.every((s) => seen.get(s.id) === s.mapping)
      ? live
      : refuse({ error: "changed" });
  }

  /** The mapping as it is saved, once its asset is known to be in use here. */
  async function mappingAt(
    client: PoolClient,
    siteId: string,
    given: MachineMapping,
  ): Promise<MachineMapping> {
    const mapping = tidyMapping({
      ...given,
      asset_id: given.asset_id.toLowerCase(),
    });
    invalid(mappingProblem(mapping));
    const { rowCount } = await client.query(
      `SELECT 1 FROM asset WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL
         AND state <> 'retired' FOR KEY SHARE`,
      [mapping.asset_id, siteId],
    );
    if (!rowCount) invalid({ field: "asset", problem: "unknown" });
    return mapping;
  }

  const columns = (mapping: MachineMapping) => ({
    ...mapping,
    words: JSON.stringify(mapping.words),
  });
  const saveMapping = (
    tx: ActorTx,
    siteId: string,
    feedId: string,
    signalId: string,
    number: number,
    mapping: MachineMapping,
  ) =>
    createRecord(tx, "machine_mapping", {
      site_id: siteId,
      feed_id: feedId,
      signal_id: signalId,
      number,
      ...columns(mapping),
    });

  /** Saves a feed's name, which no other at the site has. */
  async function named<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      if (
        error instanceof Error &&
        "constraint" in error &&
        error.constraint === "machine_feed_name_once"
      )
        return refuse({ error: "name_taken" });
      throw error;
    }
  }

  return {
    list: (actorId: string, siteId: string) =>
      reading(
        actorId,
        siteId,
        async (db): Promise<MachineFeeds> => ({
          feeds: await viewsOf(db, siteId, null),
        }),
      ),

    senders: (actorId: string, siteId: string) =>
      reading(
        actorId,
        siteId,
        async (db): Promise<MachineSenders> => ({
          senders: await sendersAt(db, siteId),
        }),
      ),

    detail: (actorId: string, siteId: string, feedId: string) =>
      reading(actorId, siteId, (db) => viewOf(db, siteId, feedId)),

    create: (actorId: string, siteId: string, body: MachineFeedCreate) =>
      change(actorId, siteId, async (tx) => {
        const id = body.id.toLowerCase();
        const { rows } = await tx.client.query<FeedRow>(
          "SELECT * FROM machine_feed WHERE id = $1",
          [id],
        );
        const [before] = rows;
        if (before)
          return before.site_id === siteId && !before.deleted_at
            ? viewOf(tx.client, siteId, id)
            : refuse({ error: "id_taken" });
        invalid(machineNameProblem(body.name));
        const sender_id = body.sender_id.toLowerCase();
        if (
          !(await sendersAt(tx.client, siteId)).some((s) => s.id === sender_id)
        )
          return refuse({ error: "sender_unavailable" });
        await named(() =>
          createRecord(tx, "machine_feed", {
            id,
            site_id: siteId,
            name: body.name.trim(),
            sender_id,
            state_since: now(),
          }),
        );
        return viewOf(tx.client, siteId, id);
      }),

    rename: (
      actorId: string,
      siteId: string,
      feedId: string,
      body: { version: number; name: string },
    ) =>
      change(actorId, siteId, async (tx) => {
        const feed = await held(tx.client, siteId, feedId);
        invalid(machineNameProblem(body.name));
        const name = body.name.trim();
        if (feed.name !== name) {
          if (feed.version !== body.version)
            return refuse({ error: "changed" });
          await named(() =>
            updateRecord(tx, "machine_feed", feed.id, { name }),
          );
        }
        return viewOf(tx.client, siteId, feedId);
      }),

    /** How often its sender shows it is there, or null for never (#1737). */
    expectHeartbeat: (
      actorId: string,
      siteId: string,
      feedId: string,
      body: { version: number; heartbeat_seconds: number | null },
    ) =>
      change(actorId, siteId, async (tx) => {
        const feed = await held(tx.client, siteId, feedId);
        const { heartbeat_seconds } = body;
        if (
          heartbeat_seconds !== null &&
          (heartbeat_seconds < MACHINE_HEARTBEAT_MIN ||
            heartbeat_seconds > MACHINE_HEARTBEAT_MAX)
        )
          return refuse({ error: "bad_request" });
        if (feed.heartbeat_seconds !== heartbeat_seconds) {
          if (feed.version !== body.version)
            return refuse({ error: "changed" });
          await updateRecord(tx, "machine_feed", feed.id, {
            heartbeat_seconds,
          });
        }
        return viewOf(tx.client, siteId, feedId);
      }),

    /** What is covered, missing and last known in one window, up to now. */
    coverage: (
      actorId: string,
      siteId: string,
      feedId: string,
      asked: { from?: Date; until?: Date },
    ) =>
      answered(async (): Promise<MachineCoverage> => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
          await access(client, actorId, siteId);
          // Taken once the snapshot is, so nothing in it is from later.
          const at = now();
          const until = asked.until && asked.until < at ? asked.until : at;
          const from = asked.from ?? new Date(until.getTime() - COVERAGE_MS);
          const length = until.getTime() - from.getTime();
          if (length <= 0 || length > MACHINE_COVERAGE_MAX_MS)
            return refuse({ error: "bad_request" });
          return await coverageAt(client, siteId, feedId, { from, until }, at);
        } finally {
          await client.query("ROLLBACK");
          client.release();
        }
      }),

    remove: (
      actorId: string,
      siteId: string,
      feedId: string,
      version: number,
    ) =>
      change(actorId, siteId, async (tx) => {
        const feed = await held(tx.client, siteId, feedId);
        if (feed.version !== version) return refuse({ error: "changed" });
        await removeRecord(tx, "machine_feed", feed.id, {
          ...(feed.state === "on" && {
            state: "off",
            state_since: now(),
            state_by: actorId,
          }),
        });
        return { removed: true as const };
      }),

    addSignal: (
      actorId: string,
      siteId: string,
      feedId: string,
      { id: given, name: named, ...rest }: MachineSignalCreate,
    ) =>
      change(actorId, siteId, async (tx) => {
        const feed = await held(tx.client, siteId, feedId);
        const id = given.toLowerCase();
        const { rows } = await tx.client.query<SignalRow>(
          "SELECT * FROM machine_signal WHERE id = $1",
          [id],
        );
        const [before] = rows;
        if (before)
          return before.feed_id === feed.id && !before.deleted_at
            ? viewOf(tx.client, siteId, feedId)
            : refuse({ error: "id_taken" });
        invalid(machineNameProblem(named));
        const name = named.trim();
        const live = (await signalsOf(tx.client, feedId)).filter(
          (s) => !s.deleted_at,
        );
        if (live.some((s) => s.name === name))
          return refuse({ error: "name_taken" });
        const mapping = await mappingAt(tx.client, siteId, rest);
        await createRecord(tx, "machine_signal", {
          id,
          site_id: siteId,
          feed_id: feedId,
          name,
          ...columns(mapping),
        });
        await saveMapping(tx, siteId, feedId, id, 1, mapping);
        return viewOf(tx.client, siteId, feedId);
      }),

    editSignal: (
      actorId: string,
      siteId: string,
      feedId: string,
      signalId: string,
      { mapping: seen, ...rest }: MachineSignalEdit,
    ) =>
      change(actorId, siteId, async (tx) => {
        await held(tx.client, siteId, feedId);
        const signal =
          (await signalsOf(tx.client, feedId)).find(
            (s) => s.id === signalId && !s.deleted_at,
          ) ?? refuse({ error: "not_found" });
        const mapping = await mappingAt(tx.client, siteId, rest);
        // Sent again, or saved with nothing changed: what is there is what was asked for.
        const unchanged =
          JSON.stringify(tidyMapping(signal)) === JSON.stringify(mapping);
        if (!unchanged) {
          if (signal.mapping !== seen) return refuse({ error: "changed" });
          await updateRecord(tx, "machine_signal", signal.id, {
            ...columns(mapping),
            mapping: signal.mapping + 1,
          });
          await saveMapping(
            tx,
            siteId,
            feedId,
            signal.id,
            signal.mapping + 1,
            mapping,
          );
        }
        return viewOf(tx.client, siteId, feedId);
      }),

    removeSignal: (
      actorId: string,
      siteId: string,
      feedId: string,
      signalId: string,
      seen: number,
    ) =>
      change(actorId, siteId, async (tx) => {
        await held(tx.client, siteId, feedId);
        const signal =
          (await signalsOf(tx.client, feedId)).find((s) => s.id === signalId) ??
          refuse({ error: "not_found" });
        if (!signal.deleted_at) {
          if (signal.mapping !== seen) return refuse({ error: "changed" });
          await removeRecord(tx, "machine_signal", signal.id);
        }
        return viewOf(tx.client, siteId, feedId);
      }),

    /**
     * Turns it on for exactly the feed and signals the Admin saw, and approves
     * each as it is. Sent again while all of it still stands, it writes nothing.
     */
    turnOn: (
      actorId: string,
      siteId: string,
      feedId: string,
      body: MachineTurn,
    ) =>
      change(actorId, siteId, async (tx) => {
        const feed = await held(tx.client, siteId, feedId);
        const live = await signalsAsSeen(tx.client, feedId, body);
        if (live.length === 0) return refuse({ error: "no_signals" });
        const waiting = live.filter((s) => s.approved !== s.mapping);
        if (feed.state === "on" && waiting.length === 0)
          return viewOf(tx.client, siteId, feedId);
        if (feed.version !== body.version) return refuse({ error: "changed" });
        for (const signal of waiting)
          await updateRecord(tx, "machine_signal", signal.id, {
            approved: signal.mapping,
          });
        if (feed.state !== "on")
          await updateRecord(tx, "machine_feed", feed.id, {
            state: "on",
            state_since: now(),
            state_by: actorId,
          });
        return viewOf(tx.client, siteId, feedId);
      }),

    /**
     * Turns off exactly the feed and signals the Admin saw. One that isn't on is
     * left as it is, whatever they saw, so a turn off sent again answers the same.
     */
    turnOff: (
      actorId: string,
      siteId: string,
      feedId: string,
      body: MachineTurn,
    ) =>
      change(actorId, siteId, async (tx) => {
        const feed = await held(tx.client, siteId, feedId);
        if (feed.state === "on") {
          await signalsAsSeen(tx.client, feedId, body);
          if (feed.version !== body.version)
            return refuse({ error: "changed" });
          await updateRecord(tx, "machine_feed", feed.id, {
            state: "off",
            state_since: now(),
            state_by: actorId,
          });
        }
        return viewOf(tx.client, siteId, feedId);
      }),

    events: (
      actorId: string,
      siteId: string,
      feedId: string,
      {
        result,
        before,
        limit = PAGE,
      }: { result?: MachineResult; before?: string; limit?: number },
    ) =>
      reading(actorId, siteId, async (db): Promise<MachineEventPage> => {
        await viewOf(db, siteId, feedId);
        const cursor = before === undefined ? null : decodeCursor(before);
        const { rows } = await db.query<EventRow>(
          `${EVENT}
           WHERE e.feed_id = $1 AND ($2::text IS NULL OR e.result = $2)
             AND ($3::timestamptz IS NULL OR (e.received_at, e.id) < ($3::timestamptz, $4::uuid))
           ORDER BY e.received_at DESC, e.id DESC LIMIT $5`,
          [
            feedId,
            result ?? null,
            cursor?.at ?? null,
            cursor?.id ?? null,
            limit + 1,
          ],
        );
        const events = rows.slice(0, limit).map(eventOf);
        const last = events.at(-1);
        return {
          events,
          next:
            rows.length > limit && last
              ? encodeCursor(last.received_at, last.id)
              : null,
        };
      }),

    event: (actorId: string, siteId: string, feedId: string, id: string) =>
      reading(actorId, siteId, async (db): Promise<MachineEventView> => {
        await viewOf(db, siteId, feedId);
        const { rows } = await db.query<EventRow>(
          `${EVENT} WHERE e.feed_id = $1 AND e.id = $2`,
          [feedId, id],
        );
        return rows[0] ? eventOf(rows[0]) : refuse({ error: "not_found" });
      }),

    tests: (actorId: string, siteId: string, feedId: string) =>
      reading(actorId, siteId, async (db): Promise<MachineTests> => {
        await viewOf(db, siteId, feedId);
        return { tests: await testsOf(db, siteId, feedId) };
      }),

    /** An event an Admin wrote themselves, read as the gateway's would be. */
    test: (actorId: string, siteId: string, feedId: string, body: unknown) =>
      change(actorId, siteId, async (tx): Promise<MachineTests> => {
        await held(tx.client, siteId, feedId);
        const { eventId, sent } = readSent(body);
        if (!sent) return refuse({ error: "bad_request" });
        const signals = await signalsNamed(tx.client, feedId, [sent.signal]);
        await saveTest(
          tx.client,
          siteId,
          feedId,
          eventId,
          sent,
          signals.get(sent.signal),
          now(),
        );
        await tx.client.query("SELECT hum_prune_machine_tests($1)", [feedId]);
        return { tests: await testsOf(tx.client, siteId, feedId) };
      }),

    /** The last good reading of each signal of a machine, for anyone who reads the machine. */
    assetSignals: (actorId: string, siteId: string, assetId: string) =>
      answered(async (): Promise<AssetMachineSignals> => {
        const { rowCount } = await pool.query(
          `SELECT 1 FROM asset a JOIN site s ON s.id = a.site_id
           WHERE a.id = $2 AND a.site_id = $3 AND a.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
          [actorId, assetId, siteId],
        );
        if (
          !rowCount ||
          !mayDo(await rolesAt(pool, actorId, siteId), "readSiteRecords")
        )
          return refuse({ error: "not_found" });
        const { rows } = await pool.query<{
          id: string;
          sender_name: string;
          good: LastGood | null;
        }>(
          `SELECT s.id, p.name AS sender_name, last.good
           FROM machine_signal s
           JOIN machine_feed f ON f.id = s.feed_id AND f.deleted_at IS NULL
           JOIN person p ON p.id = f.sender_id
           ${lastGood("true")}
           WHERE s.asset_id = $1 AND s.deleted_at IS NULL
           ORDER BY s.created_at, s.id`,
          [assetId],
        );
        return {
          signals: rows.flatMap(({ id, sender_name, good }) => {
            const last = goodOf(good);
            return good && last
              ? [
                  {
                    signal_id: id,
                    meaning: good.read_with.meaning,
                    measures: good.read_with.measures,
                    ...last,
                    sender_name,
                  },
                ]
              : [];
          }),
        };
      }),

    /** Deletes tests past their 7 days. */
    prune: async () => {
      await pool.query("SELECT hum_prune_machine_tests()");
    },
  };
}

export type MachineFeedsService = ReturnType<typeof createMachineFeeds>;
