import { type ActorTx, withActor } from "@hum/db";
import { type ApprovalRule, approvalRuleMatches } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  type Moment,
  momentsOf,
  type PlacesThen,
  type RuleThen,
  ruleThatApplied,
  type SiteThen,
  type Trail,
  type TrailEntry,
} from "./approval-history.ts";
import {
  asReadAll,
  lockApprovals,
  type RuledWork,
  rulesNow,
} from "./approval-rules.ts";
import { STARTED } from "./approvals-waiting.ts";
import {
  approvalAsksOn,
  askAtUpgrade,
  ruledWorkOf,
} from "./work-order-approvals.ts";

/**
 * Holds work that should have waited (#1481). Hum had approval rules before it
 * had approvals: a rule could be on and match, and nobody was asked. Such work
 * must wait once Hum can ask (Approval rule 1), so the server runs this after
 * the migrations and before it answers anyone.
 *
 * It reads what to do from the database every time and keeps no mark that it
 * ran. A stop half way, several servers at once, and a Hum that went back to
 * its older version and forward again all end the same: a work order that was
 * ever asked about is never looked at again.
 */

type Db = Pool | PoolClient;

/** Who asked, on the approvals made here: how they are found afterwards. */
export const APPROVAL_UPGRADE_ACTOR = "system:approval-upgrade";

const BATCH = 500;

interface OrderNow extends RuledWork {
  id: string;
  site_id: string;
  code: string | null;
  started: boolean;
}

/** Open work nobody was ever asked about, at sites with a rule on. */
async function neverAsked(
  db: Db,
  only: string | null = null,
): Promise<OrderNow[]> {
  const { rows } = await db.query<
    Record<string, unknown> & Pick<OrderNow, "id" | "site_id" | "code">
  >(
    `SELECT w.id, w.site_id, w.code, w.work_type, w.estimated_cost, w.location_id, w.asset_id,
            ${STARTED} AS started
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE s.approval_rules_on AND s.deleted_at IS NULL AND w.deleted_at IS NULL
       AND w.status NOT IN ('complete', 'closed', 'cancelled')
       AND EXISTS (SELECT 1 FROM approval_rule r
                   WHERE r.site_id = s.id AND r.enabled AND r.deleted_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM work_order_approval a WHERE a.work_order_id = w.id)
       AND ($1::uuid IS NULL OR w.id = $1)
     ORDER BY w.site_id, w.created_at, w.id`,
    [only],
  );
  return rows.map((row) => ({
    id: row.id,
    site_id: row.site_id,
    code: row.code,
    started: row.started === true,
    ...ruledWorkOf(row),
  }));
}

interface AuditRow {
  record_id: string;
  seq: string;
  action: string;
  source: string | null;
  txid: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}

/** Audit entries of these records that made them or changed one of `fields`, by record, oldest first. */
async function trailsOf<T>(
  db: Db,
  table: "site" | "approval_rule" | "work_order",
  ids: readonly string[],
  fields: readonly string[],
  read: (row: Record<string, unknown>) => T,
): Promise<Map<string, TrailEntry<T>[]>> {
  const part = (value: string) =>
    `jsonb_build_object(${fields.map((f) => `'${f}', ${value} -> '${f}'`).join(", ")})`;
  const { rows } = await db.query<AuditRow>(
    `SELECT * FROM (
       SELECT record_id, id::text AS seq, action, source, sync_txid::text AS txid,
              CASE WHEN before_value IS NOT NULL THEN ${part("before_value")} END AS before,
              ${part("after_value")} AS after
       FROM audit_entry
       WHERE table_name = $1 AND record_id = ANY ($2::uuid[])) e
     WHERE before IS DISTINCT FROM after
     ORDER BY record_id, seq::bigint`,
    [table, ids],
  );
  const trails = new Map<string, TrailEntry<T>[]>(ids.map((id) => [id, []]));
  for (const { record_id, seq, before, after, ...entry } of rows)
    trails.get(record_id)?.push({
      ...entry,
      seq: Number(seq),
      before: before && read(before),
      after: read(after),
    });
  return trails;
}

const siteThen = (row: Record<string, unknown>): SiteThen => ({
  on: row.approval_rules_on === true,
});
const ruleThen = (row: Record<string, unknown>): RuleThen => ({
  on: row.enabled === true && row.deleted_at == null,
  work_type: (row.work_type as RuleThen["work_type"]) ?? null,
  cost_over: row.cost_over == null ? null : Number(row.cost_over),
  asset_id: (row.asset_id as string | null) ?? null,
  location_id: (row.location_id as string | null) ?? null,
});

const RULE_FIELDS = [
  "enabled",
  "deleted_at",
  "work_type",
  "cost_over",
  "asset_id",
  "location_id",
];
const WORK_FIELDS = ["work_type", "estimated_cost", "location_id", "asset_id"];

const placeKey = (
  { seq }: Pick<Moment, "seq">,
  { asset_id, location_id }: RuledWork,
) => [seq, asset_id, location_id].join();

/** What each work's asset and location sat under at those moments, from the trail. */
async function placesThen(
  db: Db,
  moments: readonly Moment[],
): Promise<PlacesThen> {
  const wanted = new Map(
    moments.flatMap((moment) =>
      [moment.work, moment.before].flatMap((work) =>
        work ? [[placeKey(moment, work), { ...work, seq: moment.seq }]] : [],
      ),
    ) as [string, RuledWork & { seq: number }][],
  );
  const keys = [...wanted.keys()];
  const at = [...wanted.values()];
  const { rows } = await db.query<{ key: string; within: string[] | null }>(
    `WITH RECURSIVE up AS (
       SELECT w.key, w.seq, start.kind, start.id
       FROM unnest($1::text[], $2::bigint[], $3::uuid[], $4::uuid[]) AS w (key, seq, asset_id, location_id)
       CROSS JOIN LATERAL (VALUES ('asset', w.asset_id), ('location', w.location_id)) AS start (kind, id)
       WHERE start.id IS NOT NULL
       UNION
       SELECT up.key, up.seq, up.kind, (was.after_value ->> 'parent_id')::uuid
       FROM up CROSS JOIN LATERAL (
         SELECT e.after_value FROM audit_entry e
         WHERE e.table_name = up.kind AND e.record_id = up.id AND e.id <= up.seq
         ORDER BY e.id DESC LIMIT 1) was
       WHERE was.after_value ->> 'parent_id' IS NOT NULL
     )
     SELECT key, CASE WHEN bool_and(EXISTS (
              SELECT 1 FROM audit_entry e
              WHERE e.table_name = up.kind AND e.record_id = up.id AND e.id <= up.seq))
            THEN array_agg(id) END AS within
     FROM up GROUP BY key`,
    [
      keys,
      at.map(({ seq }) => seq),
      at.map(({ asset_id }) => asset_id),
      at.map(({ location_id }) => location_id),
    ],
  );
  const found = new Map(
    rows.map(({ key, within }) => [key, within && new Set(within)]),
  );
  return (moment, work) => found.get(placeKey(moment, work)) ?? null;
}

interface Found {
  order: OrderNow;
  /** The rule to ask under, or that its history doesn't show enough. */
  rule: ApprovalRule | "unknown";
}

/** Of work at one site that nobody was asked about, what a rule applied to. */
async function applied(
  db: Db,
  site: string,
  orders: readonly OrderNow[],
): Promise<Found[]> {
  const rules = (await rulesNow(db, site)).filter((rule) => rule.enabled);
  // Only what a rule matches today can be asked about, so only its trail is read.
  const matching = (await asReadAll(db, site, orders)).filter((order) =>
    rules.some((rule) => approvalRuleMatches(rule, order)),
  );
  if (matching.length === 0) return [];
  const [siteEntries, ruleEntries, workEntries] = [
    await trailsOf(db, "site", [site], ["approval_rules_on"], siteThen),
    await trailsOf(
      db,
      "approval_rule",
      rules.map(({ id }) => id),
      RULE_FIELDS,
      ruleThen,
    ),
    await trailsOf(
      db,
      "work_order",
      matching.map(({ id }) => id),
      WORK_FIELDS,
      ruledWorkOf,
    ),
  ];
  const trail = <T>(
    of: Map<string, TrailEntry<T>[]>,
    id: string,
    now: T,
  ): Trail<T> => ({ now, entries: of.get(id) ?? [] });
  const read = matching.map((order) => ({
    order,
    trail: trail(workEntries, order.id, ruledWorkOf({ ...order })),
  }));
  // A rule that names no place now may have named one then.
  const placed = [...ruleEntries.values()]
    .flat()
    .some(({ after }) => after.asset_id ?? after.location_id);
  const places = placed
    ? await placesThen(
        db,
        read.flatMap(({ trail }) => momentsOf(trail).moments),
      )
    : () => null;
  const found: Found[] = [];
  for (const { order, trail: work } of read) {
    const rule = ruleThatApplied({
      site: trail(siteEntries, site, { on: true }),
      rules: rules.map((rule) => ({
        rule,
        trail: trail(ruleEntries, rule.id, {
          on: true,
          work_type: rule.work_type,
          cost_over: rule.cost_over,
          asset_id: rule.place?.kind === "asset" ? rule.place.id : null,
          location_id: rule.place?.kind === "location" ? rule.place.id : null,
        }),
      })),
      work: { now: order, trail: work },
      asksOn: work.entries.some(
        ({ action, source }) => action === "create" && source === "import",
      )
        ? await approvalAsksOn(db, order.id)
        : "change",
      placesThen: places,
    });
    if (rule) found.push({ order, rule });
  }
  return found;
}

/** Asks about one work order, if it still should once it is locked. */
async function hold(tx: ActorTx, id: string): Promise<boolean> {
  await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
  const { rows } = await tx.client.query<{ site_id: string }>(
    "SELECT site_id FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
    [id],
  );
  const site = rows[0]?.site_id;
  if (!site) return false;
  await lockApprovals(tx, site, "work_order");
  const [order] = await neverAsked(tx.client, id);
  if (!order || order.started) return false;
  const [found] = await applied(tx.client, site, [order]);
  if (!found || found.rule === "unknown") return false;
  await askAtUpgrade(tx, site, id, ruledWorkOf({ ...order }), found.rule);
  return true;
}

export interface UpgradeHolds {
  /** Work orders this run asked about. */
  held: number;
  /** Already started, so left alone though a rule applied (Ife, 2026-12-26). */
  started: number;
  /** Not asked about, because their history doesn't show whether a rule applied. */
  unknown: string[];
}

/** The work order the pass stopped at, and how many it had asked about. */
export class ApprovalUpgradeError extends Error {
  constructor(at: string, held: number, cause: unknown) {
    super(
      `stopped at ${at} after asking about ${held}: ${cause instanceof Error ? cause.message : cause}`,
      { cause },
    );
  }
}

/** Goes through all the work that should have waited, and asks with `ask`. */
async function holdAll(
  db: Db,
  ask: (id: string) => Promise<boolean>,
): Promise<UpgradeHolds> {
  const done: UpgradeHolds = { held: 0, started: 0, unknown: [] };
  const orders = await neverAsked(db);
  for (const site of new Set(orders.map(({ site_id }) => site_id))) {
    const here = orders.filter(({ site_id }) => site_id === site);
    for (let from = 0; from < here.length; from += BATCH)
      for (const { order, rule } of await applied(
        db,
        site,
        here.slice(from, from + BATCH),
      )) {
        if (rule === "unknown") {
          if (!order.started) done.unknown.push(order.code ?? order.id);
        } else if (order.started) done.started += 1;
        else
          try {
            if (await ask(order.id)) done.held += 1;
          } catch (err) {
            throw new ApprovalUpgradeError(
              order.code ?? order.id,
              done.held,
              err,
            );
          }
      }
  }
  return done;
}

/** Holds all the work that should have waited, one transaction for each. */
export const holdWorkFromBefore = (pool: Pool): Promise<UpgradeHolds> =>
  holdAll(pool, (id) =>
    withActor(pool, APPROVAL_UPGRADE_ACTOR, (tx) => hold(tx, id)),
  );

/**
 * The same for a package from before approvals (#1487), in the restore's own
 * transaction. The server that serves it started on an empty database, so its
 * own pass is over, and work could start before the next one.
 */
export async function holdRestoredWork(
  client: PoolClient,
): Promise<UpgradeHolds> {
  await client.query("SELECT set_config('hum.actor', $1, true)", [
    APPROVAL_UPGRADE_ACTOR,
  ]);
  return holdAll(client, (id) =>
    hold({ actor: APPROVAL_UPGRADE_ACTOR, client }, id),
  );
}

/** What the log says of a pass (Approval rule 1). */
export function logHolds({ held, started, unknown }: UpgradeHolds) {
  if (held > 0)
    console.log(
      `approvals: ${held} work order(s) from before this version now wait for approval; ${started} already started and carry on`,
    );
  if (unknown.length > 0)
    console.warn(
      `approvals: ${unknown.length} work order(s) don't wait, because their audit trail doesn't show whether a rule applied: ${unknown.join(", ")}`,
    );
}
