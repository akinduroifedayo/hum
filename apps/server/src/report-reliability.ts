import { t } from "@hum/i18n/server";
import {
  addDays,
  type PickValue,
  type PmComplianceRangeError,
  pmComplianceRange,
  pmDay,
  siteToday,
} from "@hum/session";
import {
  type ReliabilityAnswer,
  type ReliabilityAsset,
  type ReliabilityCalendar,
  type ReliabilityPeriod,
  type ReliabilityStop,
  type ReliabilityTargets,
  reliabilityPeriods,
  reliabilityStopsNeeded,
} from "@hum/session/report-reliability";
import type { Pool, PoolClient } from "pg";
import { openStopOrder } from "./access.ts";
import { pmShared } from "./pms.ts";
import { shiftsOf } from "./schedule.ts";
import { shiftRun } from "./shift-instants.ts";

const { readablePmSite } = pmShared;

export type ReliabilityService = ReturnType<typeof createReliabilityService>;

/** A live site's time zone and when its records start; null for any other. */
export async function siteHistory(
  db: Pool | PoolClient,
  site: string,
): Promise<{ time_zone: string; recorded_from: string | null } | null> {
  const { rows } = await db.query<{
    time_zone: string;
    recorded_from: Date | null;
  }>(
    `SELECT time_zone, (SELECT e.created_at FROM audit_entry e
       WHERE e.site_id = s.id ORDER BY e.id LIMIT 1) AS recorded_from
     FROM site s WHERE s.id = $1 AND s.deleted_at IS NULL`,
    [site],
  );
  const row = rows[0];
  return row
    ? {
        time_zone: row.time_zone,
        recorded_from: row.recorded_from?.toISOString() ?? null,
      }
    : null;
}

interface StopRow {
  id: string;
  asset_id: string;
  stopped_at: Date;
  start_uncertain: boolean;
  restarted_at: Date | null;
  work_order_id: string | null;
  work_order_code: string | null;
  cause: PickValue | null;
}

async function stopsAt(
  db: PoolClient,
  site: string,
  since: string,
  until: string,
  assetType: string | null,
): Promise<ReliabilityStop[]> {
  const { rows } = await db.query<StopRow>(
    `SELECT d.id, d.asset_id, d.stopped_at, d.start_uncertain, d.restarted_at, w.id AS work_order_id,
       w.code AS work_order_code, c.cause
     FROM asset_downtime d LEFT JOIN work_order w ON w.id = ${openStopOrder("d")}
       LEFT JOIN work_order_closeout c ON c.id = w.id AND c.deleted_at IS NULL
     WHERE d.site_id = $1 AND d.deleted_at IS NULL AND d.stopped_at < $3
       AND ($4::uuid IS NULL OR EXISTS (
         SELECT 1 FROM asset a
         WHERE a.id = d.asset_id AND a.asset_type_id = $4))
       AND EXISTS (
         SELECT 1 FROM asset_downtime r
         WHERE r.asset_id = d.asset_id AND r.site_id = d.site_id
           AND r.deleted_at IS NULL AND r.stopped_at < $3
           AND (r.restarted_at IS NULL OR r.restarted_at >= $2))
     ORDER BY d.stopped_at, d.id`,
    [site, since, until, assetType],
  );
  return rows.map((row) => ({
    id: row.id,
    asset_id: row.asset_id,
    work_order: row.work_order_id
      ? { id: row.work_order_id, code: row.work_order_code }
      : null,
    stopped_at: row.stopped_at.toISOString(),
    ...(row.start_uncertain && { start_uncertain: true }),
    restarted_at: row.restarted_at?.toISOString() ?? null,
    cause: row.cause && { key: row.cause.key, text: row.cause.text },
  }));
}

/** The shift runs in a period, with an archived shift's from before it was archived. */
async function calendarOf(
  db: PoolClient,
  site: string,
  { from, to, starts_at }: ReliabilityPeriod,
  time_zone: string,
): Promise<ReliabilityCalendar> {
  const shifts = await shiftsOf(db, site);
  const start = Date.parse(starts_at);
  const shift_runs: ReliabilityCalendar["shift_runs"] = [];
  for (const { id, name, archived_at, ...hours } of shifts) {
    const until =
      archived_at === null ? Number.POSITIVE_INFINITY : Date.parse(archived_at);
    for (let day = addDays(from, -1); day <= to; day = addDays(day, 1)) {
      const run = shiftRun(hours, day, time_zone);
      if (
        run &&
        run.to > run.from &&
        run.to.getTime() > start &&
        run.from.getTime() < until
      )
        shift_runs.push({
          shift: { id, name },
          day,
          from: run.from.toISOString(),
          to: run.to.toISOString(),
        });
    }
  }
  return { time_zone, shift_runs };
}

async function assetsOf(
  db: PoolClient,
  site: string,
  ids: readonly string[],
): Promise<ReliabilityAsset[]> {
  const { rows: assets } = await db.query<{
    id: string;
    code: string | null;
    name: string;
    created_at: Date;
  }>(
    `SELECT id, code, name, created_at FROM asset
     WHERE site_id = $1 AND id = ANY($2::uuid[]) ORDER BY name, id`,
    [site, ids],
  );
  const { rows: changes } = await db.query<{
    asset_id: string;
    retired: boolean;
    created_at: Date;
  }>(
    `SELECT asset_id, to_state = 'retired' AS retired, created_at
     FROM asset_event
     WHERE site_id = $1 AND asset_id = ANY($2::uuid[])
       AND from_state <> to_state AND 'retired' IN (from_state, to_state)
     ORDER BY created_at, sync_seq`,
    [site, ids],
  );
  return assets.map(({ id, code, name, created_at }) => {
    const retired: ReliabilityAsset["retired"] = [];
    for (const change of changes) {
      if (change.asset_id !== id) continue;
      const at = change.created_at.toISOString();
      const last = retired.at(-1);
      if (change.retired) retired.push({ from: at, to: null });
      else if (last) last.to = at;
    }
    return {
      id,
      code,
      name,
      recorded_from: created_at.toISOString(),
      retired,
    };
  });
}

function definitionOf(
  targets: ReliabilityTargets,
): ReliabilityAnswer["definition"] {
  const sentence = (
    target: number | null,
    say: (value: string) => string,
  ): string | null => (target === null ? null : say(target.toFixed(1)));
  return {
    downtime: {
      metric: t("server.reliability.downtime"),
      target: sentence(targets.downtime, (value) =>
        t("server.reliability.downtimeTarget", { value }),
      ),
    },
    time_to_repair: {
      metric: t("server.reliability.timeToRepair"),
      target: sentence(targets.time_to_repair, (value) =>
        t("server.reliability.timeToRepairTarget", { value }),
      ),
    },
    time_between_stops: {
      metric: t("server.reliability.timeBetweenStops"),
      target: sentence(targets.time_between_stops, (value) =>
        t("server.reliability.timeBetweenStopsTarget", { value }),
      ),
    },
  };
}

export function createReliabilityService({
  pool,
  targets: readTargets,
  now = Date.now,
}: {
  pool: Pool;
  targets: (db: PoolClient, site: string) => Promise<ReliabilityTargets>;
  now?: () => number;
}) {
  return {
    async read(
      person: string,
      site: string,
      query: { days?: string; from?: string; to?: string },
      /** Only stops of assets that are this type now; null for every asset. */
      assetType: string | null = null,
    ): Promise<
      | ReliabilityAnswer
      | { error: "not_found" }
      | ({ error: "bad_request" } & PmComplianceRangeError)
    > {
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        if (!(await readablePmSite(client, person, site)))
          return { error: "not_found" };
        const at = await siteHistory(client, site);
        if (!at) return { error: "not_found" };
        const clock = new Date(now());
        const range = pmComplianceRange(
          query,
          pmDay(siteToday(clock, at.time_zone)),
        );
        if ("problem" in range) return { error: "bad_request", ...range };

        const as_of = clock.toISOString();
        const periods = reliabilityPeriods(range, clock, at.time_zone);
        const since = periods.previous.starts_at;
        const stops = reliabilityStopsNeeded(
          await stopsAt(client, site, since, periods.period.ends_at, assetType),
          since,
          as_of,
        );
        const targets = await readTargets(client, site);
        return {
          site_id: site,
          as_of,
          recorded_from: at.recorded_from,
          ...periods,
          targets,
          definition: definitionOf(targets),
          assets: await assetsOf(client, site, [
            ...new Set(stops.map((stop) => stop.asset_id)),
          ]),
          stops,
          calendar: await calendarOf(
            client,
            site,
            periods.period,
            at.time_zone,
          ),
        };
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    },
  };
}
