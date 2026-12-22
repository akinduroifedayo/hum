import { updateRecord, withActor } from "@hum/db";
import { labourAccess } from "@hum/session";
import type { ReliabilityTargets } from "@hum/session/report-reliability";
import {
  hoursTargetProblem,
  readCostTarget,
  SITE_TARGETS,
  type SiteTarget,
  type SiteTargetProblem,
  type SiteTargets,
} from "@hum/session/site-targets";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles, heldList, mayDo } from "./access.ts";
import { readLabourSetting } from "./labour.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;
const NOT_FOUND = { error: "not_found" } as const;

type Db = Pool | PoolClient;

const COLUMNS = {
  downtime: "downtime_target_hours",
  time_to_repair: "time_to_repair_target_hours",
  time_between_stops: "time_between_stops_target_hours",
  cost: "cost_target_monthly",
} as const satisfies Record<SiteTarget, string>;

const HOURS = `${COLUMNS.downtime}::float8 AS downtime,
  ${COLUMNS.time_to_repair}::float8 AS time_to_repair,
  ${COLUMNS.time_between_stops}::float8 AS time_between_stops`;

type Targets = ReliabilityTargets & { cost: string | null };
type Stored = Targets & { currency: string };

type TargetRefusal = { error: "bad_request" } & (
  | { field: SiteTarget; problem: SiteTargetProblem }
  | { field: "currency"; problem: "not_site_currency" }
  | { field: "targets"; problem: "missing" }
);

type SavedTargets =
  | SiteTargets
  | { error: "not_found" | "role_refused" }
  | TargetRefusal;

/** The site's stop targets, read with whatever snapshot `db` holds. */
export async function readReliabilityTargets(
  db: Db,
  site: string,
): Promise<ReliabilityTargets> {
  const { rows } = await db.query<ReliabilityTargets>(
    `SELECT ${HOURS} FROM site WHERE id = $1`,
    [site],
  );
  const targets = rows[0];
  if (!targets) throw new Error(`no site to read targets for: ${site}`);
  return targets;
}

async function storedTargets(
  db: Db,
  site: string,
  lock = false,
): Promise<Stored | null> {
  const fields = `currency, ${COLUMNS.cost}::text AS cost, ${HOURS}`;
  const { rows } = await db.query<Stored>(
    lock
      ? `SELECT ${fields} FROM site WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE`
      : `SELECT ${fields} FROM site WHERE id = $1 AND deleted_at IS NULL`,
    [site],
  );
  return rows[0] ?? null;
}

async function seesCostTarget(
  db: Db,
  site: string,
  held: HeldRoles,
): Promise<boolean> {
  const { labour_cost_open } = await readLabourSetting(db, site);
  return labourAccess({ roles: heldList(held) }, labour_cost_open).cost;
}

const seenBy = ({ cost, ...rest }: Stored, seesCost: boolean): SiteTargets =>
  seesCost ? { ...rest, cost } : rest;

/** The site's targets now, without its cost target unless the reader may see labour cost. */
export async function siteTargetsNow(
  db: Db,
  site: string,
  seesCost: boolean,
): Promise<SiteTargets | null> {
  const stored = await storedTargets(db, site);
  return stored && seenBy(stored, seesCost);
}

function namedTargets(
  raw: unknown,
  currency: string,
): { named: Partial<Targets> } | TargetRefusal {
  const body: Partial<Record<SiteTarget | "currency", unknown>> =
    typeof raw === "object" && raw !== null ? raw : {};
  const named: Partial<Targets> = {};
  for (const target of SITE_TARGETS) {
    const value = body[target];
    if (value === undefined) continue;
    if (target === "cost") {
      if (body.currency !== currency)
        return {
          error: "bad_request",
          field: "currency",
          problem: "not_site_currency",
        };
      const read = readCostTarget(value, currency);
      if ("problem" in read)
        return { error: "bad_request", field: target, problem: read.problem };
      named.cost = read.amount;
      continue;
    }
    const problem = hoursTargetProblem(value);
    if (problem) return { error: "bad_request", field: target, problem };
    named[target] = value as number | null;
  }
  return Object.keys(named).length === 0
    ? { error: "bad_request", field: "targets", problem: "missing" }
    : { named };
}

export type SiteTargetsService = ReturnType<typeof createSiteTargetsService>;

/** The site's stop and cost targets: read by anyone who reads the site, changed by its Admin. */
export function createSiteTargetsService({ pool }: { pool: Pool }) {
  return {
    async read(
      person: string,
      site: string,
    ): Promise<SiteTargets | typeof NOT_FOUND> {
      const held = await readablePmSite(pool, person, site);
      if (!held) return NOT_FOUND;
      const seesCost = await seesCostTarget(pool, site, held);
      return (await siteTargetsNow(pool, site, seesCost)) ?? NOT_FOUND;
    },

    /** Changes only the targets `raw` names; null clears one. Naming `cost` needs the site's `currency` too. */
    save: (person: string, site: string, raw: unknown): Promise<SavedTargets> =>
      withActor(pool, person, async (tx): Promise<SavedTargets> => {
        const asked = await readablePmSite(tx.client, person, site);
        if (!asked) return NOT_FOUND;
        if (!mayDo(asked, "editSites")) return { error: "role_refused" };
        const before = await storedTargets(tx.client, site, true);
        if (!before) return NOT_FOUND;
        await tx.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
          person,
        ]);
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        if (!mayDo(held, "editSites")) return { error: "role_refused" };
        const read = namedTargets(raw, before.currency);
        if ("error" in read) return read;
        const seesCost = await seesCostTarget(tx.client, site, held);
        if (read.named.cost !== undefined && !seesCost)
          return { error: "role_refused" };
        await actAs(tx, held, "editSites");
        const after = { ...before, ...read.named };
        const changes: Record<string, number | string | null> = {};
        for (const target of SITE_TARGETS)
          if (after[target] !== before[target])
            changes[COLUMNS[target]] = after[target];
        if (Object.keys(changes).length > 0)
          await updateRecord(tx, "site", site, changes);
        return seenBy(after, seesCost);
      }),
  };
}
