import { createRecord, withActor } from "@hum/db";
import {
  INTERVAL_LOOK_CYCLES,
  INTERVAL_MIN_CYCLES,
  type IntervalEvidence,
  type IntervalFacts,
  type IntervalVerdict,
  intervalEvidenceCount,
  judgeIntervalAnswer,
  readsAsSafety,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { AiGateway } from "./ai.ts";
import { type Meter, readMeterHistory } from "./meter-history.ts";

/**
 * Hum's look at a PM's interval (#526; PM rule 14, AI rules 1 to 11). Each
 * time a PM's cycle ends with the work done, Hum sends the PM's own history
 * at its current interval to the site's AI once, and keeps a proposal only
 * when the answer passes every check in `judgeIntervalAnswer`. The model
 * gives numbers and opaque refs; the evidence is built here from records.
 *
 * `pm_interval_look` holds, per PM, the last cycle claimed and how many times
 * it was tried, so two server processes never ask about the same cycle and an
 * unreachable AI is tried again after an hour, at most three more times
 * (decisions.md, calls 1 and 8). No transaction is held around the send.
 */

const FEATURE = "pm_interval_proposals";
const SYSTEM_AI = "system:ai";
/** The first try and three more (decisions.md, call 8). */
const MAX_TRIES = 4;
const RETRY_AFTER = "1 hour";
/** What one look sends at most, so a busy asset can't outgrow a request. */
const MAX_STEPS = 40;
const MAX_WORK_ORDERS = 40;
const MAX_DECISIONS = 10;
const COMPLETED = ["on_time", "early", "late"];

type Db = Pool | PoolClient;

interface Candidate {
  id: string;
  site_id: string;
  cycle_index: number;
}

interface PmFacts {
  id: string;
  site_id: string;
  asset_id: string;
  title: string;
  interval_days: number | null;
  lead_days: number | null;
  meter_id: string | null;
  meter_interval: number | null;
  start_on: string | null;
  created_on: string;
  time_zone: string;
  asset_name: string;
  asset_code: string | null;
  asset_type: string;
  usable: boolean;
}

interface Cycle {
  cycle_index: number;
  outcome: string;
  due_on: string | null;
  ended_on: string;
  due_reading: number | null;
  ended_reading: number | null;
  work_order_id: string | null;
  code: string | null;
  interval_days: number | null;
  meter_interval: number | null;
  since: string;
}

interface StepRow {
  work_order_id: string;
  kind: "pass_fail" | "reading";
  section: string;
  title: string;
  min: number | null;
  max: number | null;
  unit: string | null;
  outcome: "pass" | "fail" | null;
  reading: number | null;
}

/**
 * One check or reading, gathered across the cycles by its words and unit, so
 * values in two units never share a group. Each result is judged by the
 * limits shown: the newest step's.
 */
interface StepGroup {
  ref: string;
  kind: "pass_fail" | "reading";
  section: string;
  title: string;
  unit: string | null;
  min: number | null;
  max: number | null;
  safety: boolean;
  /** Newest cycle first. */
  results: {
    cycle: Cycle;
    outcome: "pass" | "fail" | null;
    value: number | null;
    bad: boolean;
  }[];
}

interface Breakdown {
  ref: string;
  id: string;
  code: string | null;
  title: string;
  reported_on: string;
  problem: string | null;
  cause: string | null;
  remedy: string | null;
}

/** What one look gathered: what it sends, and what it checks the answer by. */
export interface IntervalLook {
  version_id: string;
  input: Record<string, string | string[]>;
  facts: IntervalFacts;
  pm: PmFacts;
  cycles: Cycle[];
  steps: StepGroup[];
  breakdowns: Breakdown[];
  meter: { name: string; unit: string; kind: "hours" | "counter" } | null;
}

const outside = (value: number, min: number | null, max: number | null) =>
  (min !== null && value < min) || (max !== null && value > max);

/** Text the model may read: never words that read as safety (AI rule 5). */
const sendable = (text: string | null) =>
  text !== null && text !== "" && !readsAsSafety(text) ? text : null;

const json = (value: unknown) => JSON.stringify(value);

/** PMs whose last completed cycle Hum hasn't looked at, or may try again. */
async function candidates(pool: Pool, now: Date, limit: number) {
  const result = await pool.query<Candidate>(
    `SELECT p.id, p.site_id, last.cycle_index
      FROM pm p
      JOIN asset a ON a.id = p.asset_id AND a.deleted_at IS NULL AND a.state <> 'retired'
      JOIN site s ON s.id = p.site_id AND s.deleted_at IS NULL
      CROSS JOIN LATERAL (
        SELECT o.cycle_index FROM pm_cycle_outcome o
        WHERE o.pm_id = p.id AND o.outcome = ANY($3::text[])
        ORDER BY o.cycle_index DESC LIMIT 1) last
      LEFT JOIN pm_interval_look l ON l.pm_id = p.id
      WHERE p.deleted_at IS NULL AND NOT p.switched_off
        AND NOT coalesce((p.schedule->>'ended')::boolean, false)
        AND (l.pm_id IS NULL OR l.cycle_index < last.cycle_index
          OR (l.cycle_index = last.cycle_index AND l.retry_at <= $1 AND l.tries < $4))
      ORDER BY p.id
      LIMIT $2`,
    [now, limit, COMPLETED, MAX_TRIES],
  );
  return result.rows;
}

/**
 * Claims one try at a cycle: a newer cycle starts again at one try, the same
 * one only once its retry time has come. Returns the try, or null when
 * another process has it.
 */
async function claim(pool: Pool, c: Candidate, now: Date) {
  const result = await pool.query<{ tries: number }>(
    `INSERT INTO pm_interval_look AS l (pm_id, site_id, cycle_index, tries, retry_at, looked_at)
      VALUES ($1, $2, $3, 1, $4::timestamptz + $5::interval, $4)
      ON CONFLICT (pm_id) DO UPDATE SET
        cycle_index = EXCLUDED.cycle_index,
        tries = CASE WHEN l.cycle_index < EXCLUDED.cycle_index THEN 1 ELSE l.tries + 1 END,
        retry_at = EXCLUDED.retry_at,
        looked_at = EXCLUDED.looked_at
      WHERE l.cycle_index < EXCLUDED.cycle_index
        OR (l.cycle_index = EXCLUDED.cycle_index AND l.retry_at <= $4 AND l.tries < $6)
      RETURNING l.tries`,
    [c.id, c.site_id, c.cycle_index, now, RETRY_AFTER, MAX_TRIES],
  );
  return result.rows[0]?.tries ?? null;
}

/** The look at this cycle is over: answered, refused or not worth asking. */
async function finish(pool: Pool, c: Candidate) {
  await pool.query(
    "UPDATE pm_interval_look SET retry_at = NULL WHERE pm_id = $1 AND cycle_index = $2",
    [c.id, c.cycle_index],
  );
}

async function readPm(db: Db, id: string) {
  const result = await db.query<PmFacts>(
    `SELECT p.id, p.site_id, p.asset_id, p.title, p.interval_days, p.lead_days,
        p.meter_id, p.meter_interval, p.start_on::text,
        (p.created_at AT TIME ZONE s.time_zone)::date::text AS created_on,
        s.time_zone, a.name AS asset_name, a.code AS asset_code,
        concat_ws(' · ', t.name, a.make, a.model) AS asset_type,
        (NOT p.switched_off AND a.state <> 'retired'
          AND NOT coalesce((p.schedule->>'ended')::boolean, false)) AS usable
      FROM pm p
      JOIN asset a ON a.id = p.asset_id AND a.deleted_at IS NULL
      JOIN site s ON s.id = p.site_id AND s.deleted_at IS NULL
      LEFT JOIN asset_type t ON t.id = a.asset_type_id
      WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [id],
  );
  return result.rows[0] ?? null;
}

async function latestVersionId(db: Db, pmId: string) {
  const result = await db.query<{ id: string }>(
    "SELECT id FROM pm_version WHERE pm_id = $1 ORDER BY number DESC LIMIT 1",
    [pmId],
  );
  return result.rows[0]?.id ?? null;
}

/**
 * The last completed cycles at the PM's current interval, newest first, each
 * with the first day of its period: the day after the cycle before it ended.
 * Skipped, paused and switched-off cycles prove nothing and are passed over;
 * a completed cycle at another interval ends the run (decisions.md, call 2).
 */
async function cyclesOf(db: Db, pm: PmFacts): Promise<Cycle[]> {
  const result = await db.query<Omit<Cycle, "since"> & { next: string }>(
    `SELECT o.cycle_index, o.outcome, o.due_on::text, o.ended_on::text,
        o.due_reading, o.ended_reading, o.work_order_id, w.code,
        (v.snapshot->>'interval_days')::int AS interval_days,
        (v.snapshot->>'meter_interval')::float8 AS meter_interval,
        (o.ended_on + 1)::text AS next
      FROM pm_cycle_outcome o
      LEFT JOIN work_order w ON w.id = o.work_order_id
      LEFT JOIN pm_version v ON v.id = w.pm_version_id
      WHERE o.pm_id = $1
      ORDER BY o.cycle_index DESC`,
    [pm.id],
  );
  const rows = result.rows;
  const looked: Cycle[] = [];
  for (const [i, row] of rows.entries()) {
    if (!COMPLETED.includes(row.outcome)) continue;
    if (
      row.interval_days !== pm.interval_days ||
      row.meter_interval !== pm.meter_interval
    )
      break;
    const before = rows[i + 1];
    const { next: _, ...cycle } = row;
    // A period never starts after its cycle ended.
    const first = before?.next ?? pm.start_on ?? pm.created_on;
    looked.push({
      ...cycle,
      since: first < row.ended_on ? first : row.ended_on,
    });
    if (looked.length === INTERVAL_LOOK_CYCLES) break;
  }
  return looked;
}

async function stepsOf(db: Db, cycles: Cycle[]): Promise<StepGroup[]> {
  const orders = cycles.flatMap((c) =>
    c.work_order_id ? [c.work_order_id] : [],
  );
  const result = await db.query<StepRow>(
    `SELECT s.work_order_id, s.kind, s.section, s.title,
        s.reading_min::float8 AS min, s.reading_max::float8 AS max,
        s.reading_unit AS unit, r.outcome, r.reading::float8 AS reading
      FROM checklist_step s
      LEFT JOIN LATERAL (
        SELECT x.outcome, x.reading FROM checklist_result x
        WHERE x.step_id = s.id ORDER BY x.sync_seq LIMIT 1) r ON true
      WHERE s.work_order_id = ANY($1::uuid[]) AND s.deleted_at IS NULL
        AND s.kind IN ('pass_fail', 'reading')
      ORDER BY s.position, s.id`,
    [orders],
  );
  const groups = new Map<string, StepGroup>();
  // Newest cycle first, so each group's limits are the latest.
  for (const cycle of cycles)
    for (const row of result.rows) {
      if (row.work_order_id !== cycle.work_order_id) continue;
      const key = json([row.kind, row.section, row.title, row.unit]);
      let group = groups.get(key);
      if (!group) {
        group = {
          ref: "",
          kind: row.kind,
          section: row.section,
          title: row.title,
          unit: row.unit,
          min: row.min,
          max: row.max,
          safety: readsAsSafety(`${row.section} ${row.title}`),
          results: [],
        };
        groups.set(key, group);
      }
      if (group.results.some((r) => r.cycle === cycle)) continue;
      if (row.kind === "pass_fail" && row.outcome)
        group.results.push({
          cycle,
          outcome: row.outcome,
          value: null,
          bad: row.outcome === "fail",
        });
      if (row.kind === "reading" && row.reading !== null)
        group.results.push({
          cycle,
          outcome: null,
          value: row.reading,
          bad: outside(row.reading, group.min, group.max),
        });
    }
  let checks = 0;
  let readings = 0;
  const all = [...groups.values()].filter((g) => g.results.length > 0);
  // Safety steps are never sent, so they take no ref.
  for (const group of all.filter((g) => !g.safety))
    group.ref = group.kind === "pass_fail" ? `c${++checks}` : `r${++readings}`;
  return all;
}

/** Breakdown work orders on the asset reported in the period (call 6). */
async function breakdownsOf(
  db: Db,
  pm: PmFacts,
  since: string,
  until: string,
): Promise<Breakdown[]> {
  const result = await db.query<Omit<Breakdown, "ref">>(
    `SELECT w.id, w.code, w.title,
        (w.created_at AT TIME ZONE $3)::date::text AS reported_on,
        c.problem->>'text' AS problem, c.cause->>'text' AS cause,
        c.remedy->>'text' AS remedy
      FROM work_order w
      LEFT JOIN work_order_closeout c ON c.id = w.id AND c.deleted_at IS NULL
      WHERE w.site_id = $1 AND w.asset_id = $2 AND w.work_type = 'breakdown'
        AND w.status <> 'cancelled' AND w.deleted_at IS NULL
        AND (w.created_at AT TIME ZONE $3)::date BETWEEN $4::date AND $5::date
      ORDER BY w.created_at DESC, w.id`,
    [pm.site_id, pm.asset_id, pm.time_zone, since, until],
  );
  return result.rows.map((row, i) => ({ ...row, ref: `w${i + 1}` }));
}

async function decisionsOf(db: Db, pm: PmFacts) {
  const result = await db.query<{
    state: string;
    from_interval_days: number | null;
    to_interval_days: number | null;
    from_meter_interval: number | null;
    to_meter_interval: number | null;
    dismiss_reason: string | null;
    decided_on: string;
  }>(
    `SELECT state, from_interval_days, to_interval_days, from_meter_interval,
        to_meter_interval, dismiss_reason,
        (decided_at AT TIME ZONE $2)::date::text AS decided_on
      FROM pm_interval_proposal
      WHERE pm_id = $1 AND state <> 'ready'
      ORDER BY decided_at DESC LIMIT $3`,
    [pm.id, pm.time_zone, MAX_DECISIONS],
  );
  return result.rows.map((row) =>
    json({
      decision: row.state,
      from: {
        interval_days: row.from_interval_days,
        meter_interval: row.from_meter_interval,
      },
      to: {
        interval_days: row.to_interval_days,
        meter_interval: row.to_meter_interval,
      },
      reason: sendable(row.dismiss_reason),
      decided_on: row.decided_on,
    }),
  );
}

/**
 * Everything one look sends and checks against, read from this PM's records
 * at its site; null when the PM isn't one Hum looks at now.
 */
export async function gatherIntervalLook(
  db: Db,
  pmId: string,
  now: Date,
): Promise<IntervalLook | null> {
  const pm = await readPm(db, pmId);
  if (!pm?.usable) return null;
  const versionId = await latestVersionId(db, pm.id);
  if (!versionId) return null;
  const waiting = await db.query(
    "SELECT 1 FROM pm_interval_proposal WHERE pm_version_id = $1 AND state = 'ready'",
    [versionId],
  );
  if (waiting.rowCount) return null;
  const cycles = await cyclesOf(db, pm);
  const oldest = cycles.at(-1);
  const newest = cycles[0];
  if (cycles.length < INTERVAL_MIN_CYCLES || !oldest || !newest) return null;

  const meterRow = pm.meter_id
    ? (
        await db.query<Meter>(
          `SELECT id, site_id, asset_id, name, unit, kind, flag_multiple, created_at
            FROM meter WHERE id = $1 AND deleted_at IS NULL`,
          [pm.meter_id],
        )
      ).rows[0]
    : undefined;
  if (pm.meter_id && !meterRow) return null;
  const average = meterRow
    ? (await readMeterHistory(db, meterRow, now)).average_per_day
    : null;

  const steps = await stepsOf(db, cycles);
  const breakdowns = await breakdownsOf(db, pm, oldest.since, newest.ended_on);
  const sent = steps.filter((g) => !g.safety).slice(0, MAX_STEPS);
  const numbered = [...cycles].reverse();
  const cycleNumber = (cycle: Cycle) => numbered.indexOf(cycle) + 1;

  const input = {
    asset_type: sendable(pm.asset_type) ?? "",
    pm: json({
      title: sendable(pm.title),
      interval_days: pm.interval_days,
      lead_days: pm.lead_days,
      meter: meterRow
        ? {
            interval: pm.meter_interval,
            unit: meterRow.unit,
            kind: meterRow.kind,
            average_per_day: average,
          }
        : null,
    }),
    cycles: numbered.map((c) =>
      json({
        cycle: cycleNumber(c),
        from: c.since,
        due_on: c.due_on,
        ended_on: c.ended_on,
        outcome: c.outcome,
        ...(meterRow && {
          due_reading: c.due_reading,
          ended_reading: c.ended_reading,
        }),
      }),
    ),
    checks: sent
      .filter((g) => g.kind === "pass_fail")
      .map((g) =>
        json({
          ref: g.ref,
          section: sendable(g.section),
          title: g.title,
          results: g.results.map((r) => ({
            cycle: cycleNumber(r.cycle),
            outcome: r.outcome,
          })),
        }),
      ),
    readings: sent
      .filter((g) => g.kind === "reading")
      .map((g) =>
        json({
          ref: g.ref,
          section: sendable(g.section),
          title: g.title,
          unit: g.unit,
          min: g.min,
          max: g.max,
          results: g.results.map((r) => ({
            cycle: cycleNumber(r.cycle),
            value: r.value,
            outside: r.bad,
          })),
        }),
      ),
    work_orders: breakdowns.slice(0, MAX_WORK_ORDERS).map((w) =>
      json({
        ref: w.ref,
        title: sendable(w.title),
        reported_on: w.reported_on,
        problem: sendable(w.problem),
        cause: sendable(w.cause),
        remedy: sendable(w.remedy),
      }),
    ),
    decisions: await decisionsOf(db, pm),
  };

  const badOf = (g: StepGroup) => g.results.filter((r) => r.bad).length;
  const facts: IntervalFacts = {
    interval_days: pm.interval_days,
    lead_days: pm.lead_days,
    meter_interval: pm.meter_interval,
    average_per_day: average,
    cycles: cycles.length,
    checks: new Map(
      sent
        .filter((g) => g.kind === "pass_fail")
        .map((g) => [g.ref, { bad: badOf(g), total: g.results.length }]),
    ),
    readings: new Map(
      sent
        .filter((g) => g.kind === "reading")
        .map((g) => [g.ref, { bad: badOf(g), total: g.results.length }]),
    ),
    work_orders: new Set(
      breakdowns.slice(0, MAX_WORK_ORDERS).map((w) => w.ref),
    ),
    // Safety steps were never sent, but their failures still count (call 4).
    anything_bad: breakdowns.length > 0 || steps.some((g) => badOf(g) > 0),
  };
  return {
    version_id: versionId,
    input,
    facts,
    pm,
    cycles,
    steps: sent,
    breakdowns,
    meter: meterRow
      ? { name: meterRow.name, unit: meterRow.unit, kind: meterRow.kind }
      : null,
  };
}

/** The evidence a verdict rests on, with real record ids, from the look. */
export function intervalEvidenceOf(
  look: IntervalLook,
  verdict: IntervalVerdict,
): IntervalEvidence {
  const { answer } = verdict;
  const group = (ref: string | null) =>
    ref === null ? undefined : look.steps.find((g) => g.ref === ref);
  const check = group(answer.check);
  const reading = group(answer.reading);
  const of = (r: StepGroup["results"][number]) => ({
    work_order_id: r.cycle.work_order_id ?? "",
    code: r.cycle.code,
    on: r.cycle.ended_on,
  });
  const cited = new Set(answer.work_orders);
  const oldest = look.cycles.at(-1);
  const newest = look.cycles[0];
  return {
    cycles: look.cycles.length,
    since: oldest?.since ?? "",
    until: newest?.ended_on ?? "",
    asset: {
      id: look.pm.asset_id,
      name: look.pm.asset_name,
      code: look.pm.asset_code,
    },
    meter: look.meter,
    check: check
      ? {
          title: check.title,
          section: check.section || null,
          bad: check.results.filter((r) => r.bad).length,
          total: check.results.length,
          results: check.results.map((r) => ({
            ...of(r),
            outcome: r.outcome ?? "pass",
          })),
        }
      : null,
    reading: reading
      ? {
          title: reading.title,
          unit: reading.unit,
          min: reading.min,
          max: reading.max,
          bad: reading.results.filter((r) => r.bad).length,
          results: reading.results.map((r) => ({
            ...of(r),
            value: r.value ?? 0,
            outside: r.bad,
          })),
        }
      : null,
    work_orders: look.breakdowns
      .filter((w) => cited.has(w.ref))
      .map((w) => ({
        id: w.id,
        code: w.code,
        title: w.title,
        reported_on: w.reported_on,
        problem: w.problem,
      })),
    breakdowns: look.breakdowns.length,
  };
}

/**
 * Keeps the proposal, under the PM's lock and the version lock: only while
 * the version Hum read is still current and nothing waits on it.
 */
async function keep(
  pool: Pool,
  look: IntervalLook,
  verdict: IntervalVerdict,
): Promise<boolean> {
  const evidence = intervalEvidenceOf(look, verdict);
  return withActor(pool, SYSTEM_AI, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    const locked = await tx.client.query(
      `SELECT 1 FROM pm WHERE id = $1 AND deleted_at IS NULL AND NOT switched_off
        FOR NO KEY UPDATE`,
      [look.pm.id],
    );
    if (!locked.rowCount) return false;
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('pm_version:' || $1, 0))",
      [look.pm.id],
    );
    if ((await latestVersionId(tx.client, look.pm.id)) !== look.version_id)
      return false;
    const waiting = await tx.client.query(
      "SELECT 1 FROM pm_interval_proposal WHERE pm_version_id = $1 AND state = 'ready'",
      [look.version_id],
    );
    if (waiting.rowCount) return false;
    await createRecord(tx, "pm_interval_proposal", {
      site_id: look.pm.site_id,
      pm_id: look.pm.id,
      pm_version_id: look.version_id,
      ...verdict.change,
      evidence: json(evidence),
      evidence_count: intervalEvidenceCount(evidence),
      visits_saved: verdict.visits_saved,
    });
    return true;
  });
}

type LookResult = "proposed" | "none" | "retry" | "skipped";

async function lookAt(
  pool: Pool,
  gateway: AiGateway,
  c: Candidate,
  now: Date,
): Promise<LookResult> {
  const tries = await claim(pool, c, now);
  if (tries === null) return "skipped";
  if (!(await gateway.ready(c.site_id, FEATURE))) {
    await finish(pool, c);
    return "none";
  }
  const look = await gatherIntervalLook(pool, c.id, now);
  if (!look) {
    await finish(pool, c);
    return "none";
  }
  const answer = await gateway.send(c.site_id, FEATURE, look.input);
  const unreachable = answer.sent
    ? answer.status === 429 || answer.status >= 500
    : answer.reason === "unreachable";
  if (unreachable) {
    // Nobody sees an error: the claim's retry time stands, until the last try.
    if (tries >= MAX_TRIES) await finish(pool, c);
    return "retry";
  }
  const verdict =
    answer.sent && answer.status >= 200 && answer.status < 300
      ? judgeIntervalAnswer(answer.body, look.facts)
      : null;
  const kept = verdict ? await keep(pool, look, verdict) : false;
  await finish(pool, c);
  return kept ? "proposed" : "none";
}

/**
 * Looks at a few PMs whose cycle just ended with the work done. Returns how
 * many proposals it kept. Run each minute from `index.ts`.
 */
export async function sweepIntervalProposals(
  pool: Pool,
  gateway: AiGateway,
  now: Date,
  limit = 5,
): Promise<number> {
  let proposed = 0;
  for (const c of await candidates(pool, now, limit))
    if ((await lookAt(pool, gateway, c, now)) === "proposed") proposed += 1;
  return proposed;
}
