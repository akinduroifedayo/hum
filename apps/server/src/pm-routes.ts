import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  editPmSchedule,
  type PmStep,
  pmDay,
  type RouteStop,
  type RouteStopsRefusal,
  readRouteStops,
  samePmTriggers,
  siteToday,
  startPmSchedule,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo } from "./access.ts";
import { type PmError, type PmRow, pmShared } from "./pms.ts";
import { routeView } from "./route-checkpoints.ts";

// Routes (#522, PM rule 1). A route is a `pm` row of kind `route` on a
// location with its stops in order; its cycles, skip, switch off and on,
// raise now, versions and `apply` are the asset PM's, in `pms.ts`. This file
// saves and lists routes.

type Db = Pool | PoolClient;
type RouteError = PmError | (RouteStopsRefusal & { error: "bad_request" });

const {
  PM_SELECT,
  DEFAULTS,
  bad,
  readInputs,
  readablePmSite,
  readPm,
  planFor,
  startFacts,
  restopped,
  persist,
  detail,
  view,
  localDay,
} = pmShared;

const ROUTE_FIELDS = [
  "version",
  "location_id",
  "title",
  "work_type",
  "sub_type_id",
  "mode",
  "interval_days",
  "start_on",
  "lead_days",
  "estimated_hours",
  "default_crew_id",
  "urgency",
  "tolerance_share",
  "checkpoints",
];

const object = (raw: unknown): raw is Record<string, unknown> =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw);

const stopRefused = (
  problem: string,
  index?: number,
  item?: number,
): RouteError => ({
  error: "bad_request",
  field: "checkpoints",
  problem,
  ...(index !== undefined && { index }),
  ...(item !== undefined && { item }),
});

/**
 * Why the stops cannot be on a route at this location, or null: each asset
 * at the site and in the location's tree (the location or any below it),
 * not Retired unless it was already a stop, and each meter a live meter of
 * its stop's asset.
 */
async function stopsProblem(
  db: PoolClient,
  site: string,
  location: string,
  stops: RouteStop[],
  kept: readonly string[],
): Promise<RouteError | null> {
  const assets = await db.query<{
    id: string;
    state: string;
    in_tree: boolean;
  }>(
    `WITH RECURSIVE tree AS (
       SELECT id FROM location WHERE id = $2 AND site_id = $1 AND deleted_at IS NULL AND undone_at IS NULL
       UNION
       SELECT l.id FROM location l JOIN tree ON l.parent_id = tree.id
       WHERE l.deleted_at IS NULL AND l.undone_at IS NULL)
     SELECT a.id, a.state, a.location_id IN (SELECT id FROM tree) AS in_tree
     FROM asset a WHERE a.site_id = $1 AND a.id = ANY($3::uuid[]) AND a.deleted_at IS NULL
       AND a.undone_at IS NULL
     ORDER BY a.id FOR SHARE OF a`,
    [site, location, stops.map((stop) => stop.asset_id)],
  );
  const meters = await db.query<{ id: string; asset_id: string }>(
    `SELECT id, asset_id FROM meter WHERE site_id = $1 AND id = ANY($2::uuid[])
       AND deleted_at IS NULL`,
    [site, stops.flatMap((stop) => stop.readings.map((r) => r.meter_id))],
  );
  const byId = new Map(assets.rows.map((asset) => [asset.id, asset]));
  const meterAsset = new Map(meters.rows.map((m) => [m.id, m.asset_id]));
  for (const [index, stop] of stops.entries()) {
    const asset = byId.get(stop.asset_id);
    if (!asset) return stopRefused("asset_not_found", index);
    if (asset.state === "retired" && !kept.includes(stop.asset_id))
      return stopRefused("asset_retired", index);
    if (!asset.in_tree) return stopRefused("asset_outside_location", index);
    for (const [item, reading] of stop.readings.entries())
      if (meterAsset.get(reading.meter_id) !== stop.asset_id)
        return stopRefused("meter_not_on_asset", index, item);
  }
  return null;
}

export function createRoutesService(pool: Pool, now = Date.now) {
  const today = (pm: PmRow) => localDay(new Date(now()), pm);

  async function summary(db: Db, pm: PmRow) {
    const open = await db.query<{ id: string; code: string; status: string }>(
      `SELECT id, code, status FROM work_order WHERE pm_id = $1 AND NOT pm_cycle_ended
         AND deleted_at IS NULL AND status NOT IN ('complete', 'closed', 'cancelled')`,
      [pm.id],
    );
    const order = open.rows[0] ?? null;
    const route = await routeView(db, pm, order?.id ?? null, 1);
    return {
      ...view(pm, today(pm)),
      last_outcome: route.outcomes[0] ?? null,
      location: route.location,
      stops: route.stops,
      open_work_order: order && route.open ? { ...order, ...route.open } : null,
    };
  }

  return {
    async list(person: string, site: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const rows = await pool.query<PmRow>(
        `${PM_SELECT}
        WHERE p.site_id=$1 AND p.deleted_at IS NULL AND p.kind = 'route'
        ORDER BY p.title,p.id`,
        [site],
      );
      return {
        routes: await Promise.all(rows.rows.map((pm) => summary(pool, pm))),
      };
    },

    async detail(person: string, site: string, id: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const pm = await readPm(pool, site, id);
      return pm?.kind === "route"
        ? detail(pool, pm, new Date(now()))
        : { error: "not_found" };
    },

    /** Creates a route (id null) or edits one; `checkpoints` lists its stops in order. */
    async save(
      person: string,
      site: string,
      id: string | null,
      raw: unknown,
    ): Promise<object> {
      return withActor(pool, person, async (tx): Promise<object> => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "buildPms")) return { error: "role_refused" };
        if (!object(raw)) return bad("route");
        const unknown = Object.keys(raw).find(
          (key) => !ROUTE_FIELDS.includes(key),
        );
        if (unknown) return bad(unknown);
        if (raw.work_type !== undefined && raw.work_type !== "preventive")
          return bad("work_type");
        if ("tolerance_share" in raw && !mayDo(held, "editSites"))
          return { error: "role_refused" };

        const current = id ? await readPm(tx.client, site, id, true) : null;
        if (id && current?.kind !== "route") return { error: "not_found" };
        if (current && raw.version !== current.version)
          return { error: "pm_changed" };
        if (current?.schedule?.ended) return { error: "pm_asset_retired" };
        const locationId =
          "location_id" in raw ? raw.location_id : current?.location_id;
        if (typeof locationId !== "string") return bad("location_id");
        const found = await tx.client.query<{ time_zone: string }>(
          `SELECT s.time_zone FROM location l
            JOIN site s ON s.id = l.site_id AND s.deleted_at IS NULL
            WHERE l.id::text = lower($1) AND l.site_id = $2 AND l.deleted_at IS NULL AND l.undone_at IS NULL
            FOR SHARE OF l`,
          [locationId, site],
        );
        const place = found.rows[0];
        if (!place) return bad("location_id");
        const location = locationId.toLowerCase();
        const moved = current !== null && location !== current.location_id;
        if (moved && !("checkpoints" in raw)) return bad("checkpoints");

        let stops = current?.checkpoints ?? [];
        if ("checkpoints" in raw || !current) {
          const read = readRouteStops(raw.checkpoints);
          if (!Array.isArray(read)) return { error: "bad_request", ...read };
          const problem = await stopsProblem(
            tx.client,
            site,
            location,
            read,
            stops.map((stop) => stop.asset_id),
          );
          if (problem) return problem;
          stops = read;
        }

        const day = pmDay(siteToday(new Date(now()), place.time_zone));
        const input = readInputs(
          { ...DEFAULTS, ...current, ...raw, asset_id: location },
          day,
        );
        if ("error" in input) return input;
        const { asset_id: _, ...fields } = input;
        const refs = await tx.client.query<{ subtype: boolean; crew: boolean }>(
          `SELECT ($2::uuid IS NULL OR EXISTS (
              SELECT 1 FROM work_sub_type t JOIN site s ON s.organisation_id=t.organisation_id
                WHERE s.id=$1 AND t.id=$2 AND t.work_type='preventive' AND t.deleted_at IS NULL
            )) AS subtype, ($3::uuid IS NULL OR EXISTS (
              SELECT 1 FROM site_crew WHERE site_id=$1 AND id=$3
                AND deleted_at IS NULL AND archived_at IS NULL
            )) AS crew`,
          [site, fields.sub_type_id, fields.default_crew_id],
        );
        if (
          !refs.rows[0]?.subtype &&
          fields.sub_type_id !== current?.sub_type_id
        )
          return bad("sub_type_id");
        if (
          !refs.rows[0]?.crew &&
          fields.default_crew_id !== current?.default_crew_id
        )
          return bad("default_crew_id");

        await actAs(
          tx,
          held,
          "tolerance_share" in raw ? "editSites" : "buildPms",
        );
        const route = {
          ...fields,
          location_id: location,
          checkpoints: JSON.stringify(stops),
        };
        const stored = current
          ? await updateRecord(tx, "pm", current.id, route)
          : await createRecord(tx, "pm", {
              ...route,
              kind: "route",
              site_id: site,
            });
        const pm = await readPm(tx.client, site, stored.id);
        if (!pm) throw new Error("pm_missing_after_save");
        const old = pm.schedule;
        if ((old || !pm.switched_off) && !old?.open) {
          const plan = planFor(pm);
          const start = startFacts(pm, day, null);
          let step: PmStep;
          if (!old) step = startPmSchedule(plan, start);
          else if (samePmTriggers(old.plan, plan))
            step = restopped(pm, { state: old, records: [], effects: [] }, day);
          else {
            const last = await tx.client.query<{ due: string | null }>(
              "SELECT max(due_on)::text AS due FROM pm_cycle_outcome WHERE pm_id=$1",
              [pm.id],
            );
            const due = last.rows[0]?.due;
            step = editPmSchedule(old, plan, {
              ...start,
              last_due_day: due ? pmDay(due) : null,
              same_meter: true,
              meter_shift: 0,
            });
          }
          await persist(tx, pm, step, null);
        }
        const saved = (await readPm(tx.client, site, pm.id)) ?? pm;
        return detail(tx.client, saved, new Date(now()));
      });
    },
  };
}
