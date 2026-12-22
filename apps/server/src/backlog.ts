import { updateRecord, withActor } from "@hum/db";
import { t } from "@hum/i18n/server";
import { recordText } from "@hum/i18n/session";
import {
  BACKLOG_MEASURES,
  type BacklogAnswer,
  type BacklogLimitProblem,
  type BacklogLimits,
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogPerson,
  type BacklogPlace,
  backlogLimitProblem,
  byBacklogOrder,
  isBacklogOrder,
  type SiteCrew,
  type WorkOrderPlan,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo } from "./access.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;
const INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export type BacklogService = ReturnType<typeof createBacklogService>;

type OrderRow = Omit<
  BacklogOrder,
  "priority" | "asset" | "locations" | "assigned"
> &
  Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id"> & {
    priority: BacklogOrder["priority"] | null;
    asset_id: string | null;
    location_id: string;
  };
type AssetRow = BacklogPlace & { location_id: string | null };
type LocationRow = BacklogPlace & {
  parent_id: string | null;
  name_message_key: string | null;
};

const rowsAt = (table: "work_order" | "asset" | "location" | "site_crew") => `(
  SELECT now_row.* FROM ${table} now_row
  WHERE now_row.site_id = $1 AND $2::timestamptz IS NULL
  UNION ALL
  SELECT then_row.* FROM (
    SELECT DISTINCT ON (record_id) after_value FROM audit_entry
    WHERE site_id = $1 AND table_name = '${table}' AND created_at <= $2
    ORDER BY record_id, id DESC
  ) entry, jsonb_populate_record(NULL::${table}, entry.after_value) then_row
)`;

async function ordersAt(
  db: PoolClient,
  site: string,
  at: Date | null,
): Promise<BacklogOrder[] | null> {
  const { rows } = await db.query<OrderRow>(
    `SELECT id, code, title, status, priority,
       scheduled_day::text AS scheduled_day, scheduled_shift_id,
       estimated_hours::float8 AS estimated_hours, planned_headcount,
       labour_hours_override::float8 AS labour_hours_override,
       asset_id, location_id, lead_id, crew_id,
       coalesce(assignee_ids, '[]'::jsonb) AS assignee_ids
     FROM ${rowsAt("work_order")} w
     WHERE status NOT IN ('closed', 'cancelled')`,
    [site, at],
  );
  const members = rows.filter(isBacklogOrder);
  const assets = new Map(
    (
      await db.query<AssetRow>(
        `SELECT id, code, name, location_id FROM ${rowsAt("asset")} a
         WHERE id = ANY($3::uuid[])`,
        [site, at, members.map((order) => order.asset_id)],
      )
    ).rows.map((asset) => [asset.id, asset]),
  );
  const locations = new Map(
    (
      await db.query<LocationRow>(
        `SELECT id, code, name, name_message_key, parent_id
         FROM ${rowsAt("location")} l`,
        [site, at],
      )
    ).rows.map((location) => [location.id, location]),
  );
  const pathTo = (id: string | null): BacklogPlace[] | null => {
    const path: BacklogPlace[] = [];
    for (let next = id; next !== null; ) {
      const location = locations.get(next);
      if (!location || path.some((place) => place.id === next)) return null;
      path.unshift({
        id: location.id,
        code: location.code,
        name: recordText(location.name_message_key, location.name),
      });
      next = location.parent_id;
    }
    return path.length > 0 ? path : null;
  };

  const crews = new Map(
    (
      await db.query<Pick<SiteCrew, "id" | "member_ids">>(
        `SELECT id, member_ids FROM ${rowsAt("site_crew")} c
         WHERE id = ANY($3::uuid[])`,
        [site, at, members.map((order) => order.crew_id)],
      )
    ).rows.map((crew) => [crew.id, crew.member_ids]),
  );
  const people = new Map(
    (
      await db.query<BacklogPerson>(
        "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
        [
          [
            ...members.flatMap((order) => [
              order.lead_id,
              ...order.assignee_ids,
            ]),
            ...[...crews.values()].flat(),
          ],
        ],
      )
    ).rows.map((person) => [person.id, person]),
  );

  const orders: BacklogOrder[] = [];
  for (const {
    asset_id,
    location_id,
    lead_id,
    assignee_ids,
    crew_id,
    priority,
    ...order
  } of members) {
    const asset = asset_id === null ? null : assets.get(asset_id);
    const path = pathTo(asset ? asset.location_id : location_id);
    const crew = crew_id === null ? [] : crews.get(crew_id);
    if (
      asset === undefined ||
      path === null ||
      crew === undefined ||
      priority === null
    )
      return null;
    const assigned: BacklogPerson[] = [];
    for (const id of new Set([lead_id, ...assignee_ids, ...crew])) {
      if (id === null) continue;
      const person = people.get(id);
      if (!person) return null;
      assigned.push(person);
    }
    orders.push({
      ...order,
      priority,
      asset: asset && { id: asset.id, code: asset.code, name: asset.name },
      locations: path,
      assigned,
    });
  }
  return orders.sort(byBacklogOrder);
}

const LIMIT_COLUMNS = {
  count: "backlog_count_limit",
  hours: "backlog_hours_limit",
} as const satisfies Record<BacklogMeasure, string>;

async function limitsOf(
  db: Pool | PoolClient,
  site: string,
  lock = false,
): Promise<BacklogLimits | null> {
  const query = `SELECT ${LIMIT_COLUMNS.count} AS count, ${LIMIT_COLUMNS.hours}::float8 AS hours
     FROM site WHERE id = $1`;
  const { rows } = await db.query<BacklogLimits>(
    lock
      ? `${query} AND deleted_at IS NULL FOR NO KEY UPDATE`
      : `${query} AND deleted_at IS NULL`,
    [site],
  );
  return rows[0] ?? null;
}

type LimitRefusal = { error: "bad_request" } & (
  | { field: BacklogMeasure; problem: BacklogLimitProblem }
  | { field: "limits"; problem: "missing" }
);

type SavedLimits =
  | BacklogLimits
  | { error: "not_found" | "role_refused" }
  | LimitRefusal;

function namedLimits(
  raw: unknown,
): { named: Partial<BacklogLimits> } | LimitRefusal {
  const body: Partial<Record<BacklogMeasure, unknown>> =
    typeof raw === "object" && raw !== null ? raw : {};
  const named: Partial<BacklogLimits> = {};
  for (const measure of BACKLOG_MEASURES) {
    const value = body[measure];
    if (value === undefined) continue;
    const problem = backlogLimitProblem(measure, value);
    if (problem) return { error: "bad_request", field: measure, problem };
    named[measure] = value as number | null;
  }
  return Object.keys(named).length === 0
    ? { error: "bad_request", field: "limits", problem: "missing" }
    : { named };
}

export function createBacklogService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  return {
    async read(
      person: string,
      site: string,
      asked: string | undefined,
    ): Promise<
      | BacklogAnswer
      | { error: "not_found" }
      | { error: "bad_request"; field: "at"; problem: "not_allowed" }
    > {
      const clock = now();
      const at = asked === undefined ? null : new Date(asked);
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        if (!(await readablePmSite(client, person, site)))
          return { error: "not_found" };
        if (
          asked !== undefined &&
          (!INSTANT.test(asked) || !(Date.parse(asked) <= clock))
        )
          return { error: "bad_request", field: "at", problem: "not_allowed" };
        const scope = {
          site_id: site,
          as_of: (at ?? new Date(clock)).toISOString(),
          definition: t("server.backlog.definitionWithHours"),
        };
        const first = await client.query<{ created_at: Date }>(
          "SELECT created_at FROM audit_entry WHERE site_id = $1 ORDER BY id LIMIT 1",
          [site],
        );
        const recorded = first.rows[0]?.created_at ?? null;
        const recorded_from = recorded?.toISOString() ?? null;
        if (at !== null && (recorded === null || at < recorded))
          return {
            state: "unavailable",
            ...scope,
            reason: "before_history",
            recorded_from,
          };
        const limits = await limitsOf(client, site);
        if (!limits) return { error: "not_found" };
        const orders = await ordersAt(client, site, at);
        return orders === null
          ? {
              state: "unavailable",
              ...scope,
              reason: "incomplete_history",
              recorded_from,
            }
          : { state: "available", ...scope, orders, limits };
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    },

    async limits(
      person: string,
      site: string,
    ): Promise<BacklogLimits | { error: "not_found" }> {
      const held = await readablePmSite(pool, person, site);
      const limits = held && (await limitsOf(pool, site));
      return limits ?? { error: "not_found" };
    },

    async saveLimits(
      person: string,
      site: string,
      raw: unknown,
    ): Promise<SavedLimits> {
      return withActor(pool, person, async (tx): Promise<SavedLimits> => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "editSites")) return { error: "role_refused" };
        const read = namedLimits(raw);
        if ("error" in read) return read;
        await actAs(tx, held, "editSites");
        const before = await limitsOf(tx.client, site, true);
        if (!before) return { error: "not_found" };
        const after = { ...before, ...read.named };
        const changes: Record<string, number | null> = {};
        for (const measure of BACKLOG_MEASURES)
          if (after[measure] !== before[measure])
            changes[LIMIT_COLUMNS[measure]] = after[measure];
        if (Object.keys(changes).length > 0)
          await updateRecord(tx, "site", site, changes);
        return after;
      });
    },
  };
}
