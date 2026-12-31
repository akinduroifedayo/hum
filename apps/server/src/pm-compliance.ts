import { updateRecord, withActor } from "@hum/db";
import { t } from "@hum/i18n/server";
import { t as sessionText } from "@hum/i18n/session";
import {
  type CheckpointResult,
  checkpointResultOf,
  countedCheckpointResults,
  PM_OUTCOMES,
  type PmAssetState,
  type PmComplianceAsset,
  type PmComplianceComparison,
  type PmComplianceEnded,
  type PmComplianceFilter,
  type PmComplianceGroupFilter,
  type PmComplianceOrder,
  type PmCompliancePmFacts,
  type PmComplianceReport,
  type PmComplianceStop,
  type PmComplianceSwitch,
  type PmCycleOutcome,
  type PmKind,
  type PmMode,
  type PmState,
  type PmTrigger,
  pmComplianceCompareRange,
  pmComplianceComparison,
  pmComplianceCycles,
  pmCompliancePeriods,
  pmCompliancePreviousRange,
  pmComplianceRange,
  pmComplianceReport,
  pmComplianceTargetProblem,
  pmComplianceWholeSite,
  pmDay,
  pmIsoDay,
  siteToday,
} from "@hum/session";
import { matchedInstant } from "@hum/session/report-period";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo } from "./access.ts";
import { readPmRecovery } from "./pm-recovery.ts";
import { confirmPmRecovery, reviewPmRecovery } from "./pm-recovery-plan.ts";
import {
  confirmPmRecoverySuggestion,
  type RecoveryConfirm,
  readPmRecoverySuggestion,
} from "./pm-recovery-suggestion.ts";
import { type PmError, pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Query = Record<string, string | undefined>;
type Bad = { error: "bad_request"; field: string; problem: string };

export type PmComplianceService = ReturnType<typeof createPmComplianceService>;

interface PmRow {
  id: string;
  code: string;
  title: string;
  kind: PmKind;
  mode: PmMode;
  asset_id: string | null;
  schedule: PmState | null;
  switched_off: boolean;
  switched_off_reason: string | null;
  switched_off_by_name: string | null;
  switched_off_at: Date | null;
  switched_off_by_import: boolean;
  not_switched_on_yet: boolean;
  first_cycle_on: string | null;
}

interface OutcomeRow {
  pm_id: string;
  cycle_index: number;
  due_on: string | null;
  ended_on: string;
  outcome: PmCycleOutcome;
  reason: string | null;
  switched_off_at: Date | null;
  imported: boolean | null;
  work_order_id: string | null;
  work_order_code: string | null;
  window_days: number | null;
  due_reading: number | null;
  governing: PmTrigger | null;
  checkpoints: { asset_id: string; outcome: PmCycleOutcome }[];
  created_at: Date;
  happened_at: Date;
  actor_name: string | null;
  actor_role: string | null;
}

interface SwitchRow {
  pm_id: string;
  off: boolean;
  off_at: string | null;
  reason: string | null;
  imported: boolean | null;
  waiting: boolean | null;
  created_at: Date;
  actor_name: string | null;
  actor_role: string | null;
}

const asIso = (at: Date | string) => new Date(at).toISOString();

async function loadFacts(
  db: Pool | PoolClient,
  site: string,
  zone: string,
  range: { from: number; to: number },
) {
  const dayOf = (at: Date | string) => pmDay(siteToday(new Date(at), zone));
  const pms = (
    await db.query<PmRow>(
      `SELECT id, code, title, kind, mode, asset_id, schedule, switched_off,
         switched_off_reason, switched_off_by_name, switched_off_at,
         switched_off_by_import, not_switched_on_yet,
         (SELECT min(CASE WHEN o.governing = 'meter' THEN o.ended_on
            ELSE coalesce(o.due_on, o.ended_on) END)::text
          FROM pm_cycle_outcome o WHERE o.pm_id = pm.id) AS first_cycle_on
       FROM pm WHERE site_id=$1 AND deleted_at IS NULL`,
      [site],
    )
  ).rows;
  const ids = pms.map((p) => p.id);

  const versions = await db.query<{
    pm_id: string;
    created_at: Date;
    crew: string | null;
  }>(
    `SELECT pm_id, created_at, snapshot->>'default_crew_id' AS crew
     FROM pm_version WHERE pm_id = ANY($1::uuid[]) ORDER BY pm_id, number`,
    [ids],
  );

  // Before 0078, only an import could switch off a PM.
  const outcomesThatMayCount = await db.query<OutcomeRow>(
    `SELECT o.pm_id, o.cycle_index, o.due_on::text, o.ended_on::text, o.outcome,
       o.reason, o.switched_off_at, o.work_order_id, w.code AS work_order_code,
       w.pm_tolerance_days AS window_days, o.due_reading::float8, o.governing,
       o.checkpoints, o.created_at,
       -- The order's own step ends its cycle, with the device's time offline.
       coalesce((SELECT least(e.made_at, e.created_at) FROM work_order_event e
         WHERE e.work_order_id = o.work_order_id AND e.created_at = o.created_at
           AND e.to_status IN ('complete', 'closed', 'cancelled')
         ORDER BY 1 LIMIT 1), o.created_at) AS happened_at,
       a.actor_name, a.actor_role,
       CASE WHEN o.outcome = 'switched_off' THEN (
         SELECT CASE WHEN (previous.after_value->>'switched_off')::boolean
           THEN coalesce((previous.after_value->>'switched_off_by_import')::boolean, true)
           END
         FROM audit_entry previous
         WHERE previous.table_name = 'pm' AND previous.record_id = o.pm_id
           AND previous.id < a.id
         ORDER BY previous.id DESC LIMIT 1
       ) END AS imported
     FROM pm_cycle_outcome o
     JOIN pm p ON p.id = o.pm_id
     LEFT JOIN work_order w ON w.id = o.work_order_id
     LEFT JOIN audit_entry a ON a.table_name = 'pm_cycle_outcome'
       AND a.record_id = o.id AND a.action = 'create'
     WHERE o.site_id = $1 AND p.deleted_at IS NULL
       AND (o.due_on BETWEEN $2::date AND $3::date
         OR o.ended_on BETWEEN $2::date AND $3::date
         OR o.cycle_index = (p.schedule->'open'->>'cycle')::int)
     ORDER BY o.pm_id, o.cycle_index`,
    [site, pmIsoDay(range.from), pmIsoDay(range.to)],
  );

  const open = await db.query<{
    id: string;
    pm_id: string;
    code: string;
    window_days: number | null;
  }>(
    `SELECT w.id, w.pm_id, w.code, w.pm_tolerance_days AS window_days
     FROM work_order w JOIN pm p ON p.id = w.pm_id
     WHERE w.site_id = $1 AND w.pm_id = ANY($2::uuid[])
       AND w.pm_cycle_index = (p.schedule->'open'->>'cycle')::int`,
    [site, ids],
  );

  const routes = new Set(
    pms.filter((p) => p.kind === "route").map((p) => p.id),
  );
  const routeOrders = [
    ...outcomesThatMayCount.rows
      .filter((o) => routes.has(o.pm_id))
      .map((o) => o.work_order_id),
    ...open.rows.filter((o) => routes.has(o.pm_id)).map((o) => o.id),
  ].filter((id): id is string => id !== null);
  const checkpoints = await db.query<{
    id: string;
    work_order_id: string;
    asset_id: string;
  }>(
    `SELECT id, work_order_id, asset_id FROM work_order_checkpoint
     WHERE work_order_id = ANY($1::uuid[]) AND deleted_at IS NULL
     ORDER BY work_order_id, position, id`,
    [routeOrders],
  );
  const results = (
    await db.query(
      `SELECT * FROM checkpoint_result WHERE work_order_id = ANY($1::uuid[])
       ORDER BY sync_seq`,
      [routeOrders],
    )
  ).rows
    .map(checkpointResultOf)
    .filter((r): r is CheckpointResult => r !== null);
  const stopsOf = (order: string | null): PmComplianceStop[] => {
    if (order === null) return [];
    const counted = countedCheckpointResults(
      results.filter((r) => r.work_order_id === order),
    );
    return checkpoints.rows.flatMap((c) => {
      const r = c.work_order_id === order ? counted.get(c.id) : undefined;
      if (!r) return [];
      return [
        {
          asset_id: c.asset_id,
          status: r.status,
          ...(r.status === "done" && { day: dayOf(r.recorded_at) }),
          reason: r.reason,
          by: { name: r.recorded_by_name, role: r.recorded_by_role },
          at: asIso(r.recorded_at),
        },
      ];
    });
  };

  const stopAssets = checkpoints.rows
    .filter((c) => open.rows.some((o) => o.id === c.work_order_id))
    .map((c) => c.asset_id);
  const changes = await db.query<{
    asset_id: string;
    to_state: PmAssetState;
    created_at: Date;
  }>(
    `SELECT asset_id, to_state, created_at FROM asset_event
     WHERE asset_id = ANY($1::uuid[]) AND from_state <> to_state
     ORDER BY created_at, sync_seq`,
    [stopAssets],
  );

  const switches = await db.query<SwitchRow>(
    `SELECT record_id AS pm_id, (after_value->>'switched_off')::boolean AS off,
       after_value->>'switched_off_at' AS off_at,
       after_value->>'switched_off_reason' AS reason,
       (after_value->>'switched_off_by_import')::boolean AS imported,
       (after_value->>'not_switched_on_yet')::boolean AS waiting,
       created_at, actor_name, actor_role
     FROM audit_entry
     WHERE table_name = 'pm' AND record_id = ANY($1::uuid[])
       AND before_value->'switched_off' IS DISTINCT FROM after_value->'switched_off'
       AND (before_value IS NOT NULL OR (after_value->>'switched_off')::boolean)
     ORDER BY id`,
    [ids],
  );

  const order = (
    id: string | null,
    code: string | null,
    window: number | null,
  ): PmComplianceOrder | null =>
    id === null ? null : { id, number: code ?? "", window_days: window };

  return {
    pms: pms.map((p): PmCompliancePmFacts => {
      const o = open.rows.find((w) => w.pm_id === p.id);
      const asset_changes: Record<string, { day: number; to: PmAssetState }[]> =
        {};
      if (o)
        for (const c of checkpoints.rows)
          if (c.work_order_id === o.id)
            asset_changes[c.asset_id] = changes.rows
              .filter((e) => e.asset_id === c.asset_id)
              .map((e) => ({ day: dayOf(e.created_at), to: e.to_state }));
      return {
        id: p.id,
        number: p.code,
        name: p.title,
        kind: p.kind,
        mode: p.mode,
        asset_id: p.asset_id,
        state: p.schedule,
        open: o
          ? {
              work_order: {
                id: o.id,
                number: o.code,
                window_days: o.window_days,
              },
              stops: stopsOf(o.id),
              asset_changes,
            }
          : null,
        versions: versions.rows
          .filter((v) => v.pm_id === p.id)
          .map((v) => ({ day: dayOf(v.created_at), default_crew_id: v.crew })),
        first_cycle_day:
          p.first_cycle_on === null ? null : pmDay(p.first_cycle_on),
        ended: outcomesThatMayCount.rows
          .filter((e) => e.pm_id === p.id)
          .map(
            (e): PmComplianceEnded => ({
              cycle: e.cycle_index,
              due_day: e.due_on === null ? null : pmDay(e.due_on),
              due_reading: e.due_reading,
              governing: e.governing,
              outcome: e.outcome,
              ended_day: pmDay(e.ended_on),
              work_order: order(
                e.work_order_id,
                e.work_order_code,
                e.window_days,
              ),
              checkpoints: e.checkpoints,
              stops: routes.has(p.id) ? stopsOf(e.work_order_id) : [],
              switched_off_at:
                e.switched_off_at === null ? null : asIso(e.switched_off_at),
              imported: e.imported,
              reason: e.reason,
              by: e.actor_name
                ? { name: e.actor_name, role: e.actor_role }
                : null,
              at: asIso(e.created_at),
              happened_at: asIso(e.happened_at),
            }),
          ),
        switches: switches.rows
          .filter((s) => s.pm_id === p.id)
          .map((s): PmComplianceSwitch => {
            const at = asIso(s.off && s.off_at ? s.off_at : s.created_at);
            return {
              off: s.off,
              day: dayOf(at),
              at,
              by: s.actor_name
                ? { name: s.actor_name, role: s.actor_role }
                : null,
              reason: s.off ? s.reason : null,
              imported: s.off && s.imported === true,
              copy_waiting: s.off && s.waiting === true,
            };
          }),
        switched_off:
          p.switched_off && p.switched_off_at
            ? {
                day: dayOf(p.switched_off_at),
                at: asIso(p.switched_off_at),
                by_name: p.switched_off_by_name,
                reason: p.switched_off_reason,
                imported: p.switched_off_by_import,
                copy_waiting: p.not_switched_on_yet,
              }
            : null,
      };
    }),
    assets: (
      await db.query<PmComplianceAsset>(
        `SELECT a.id, a.name, a.code,
           CASE WHEN l.id IS NOT NULL THEN jsonb_build_object(
             'id', l.id, 'name', hum_location_name(l, $2), 'code', l.code)
           END AS location
         FROM asset a
         LEFT JOIN location l ON l.id = a.location_id AND l.site_id = a.site_id
         WHERE a.site_id=$1`,
        [site, sessionText("session.records.unplacedAssets")],
      )
    ).rows,
    crews: (
      await db.query<{ id: string; name: string }>(
        "SELECT id, name FROM site_crew WHERE site_id=$1",
        [site],
      )
    ).rows,
  };
}

function filterOf(query: Query): PmComplianceFilter | Bad {
  const { outcome } = query;
  if (outcome === undefined) return groupFilterOf(query);
  const known = PM_OUTCOMES.find((o) => o === outcome);
  if (!known)
    return { error: "bad_request", field: "outcome", problem: "not_allowed" };
  const filter = groupFilterOf(query);
  return "error" in filter ? filter : { ...filter, outcome: known };
}

function groupFilterOf(query: Query): PmComplianceGroupFilter | Bad {
  const filter: PmComplianceGroupFilter = {};
  for (const field of ["crew", "location"] as const) {
    const id = query[field];
    if (id === undefined) continue;
    if (id !== "none" && !UUID.test(id))
      return { error: "bad_request", field, problem: "not_allowed" };
    filter[field] = id === "none" ? null : id.toLowerCase();
  }
  for (const field of ["asset", "plan"] as const) {
    const id = query[field];
    if (id === undefined) continue;
    if (!UUID.test(id))
      return { error: "bad_request", field, problem: "not_allowed" };
    filter[field] = id.toLowerCase();
  }
  return filter;
}

export function createPmComplianceService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  async function reportFor(
    person: string,
    site: string,
    query: Query,
    summarized?: PmComplianceGroupFilter,
    compare: { from?: string; to?: string } = {},
  ): Promise<
    | { report: PmComplianceReport; comparison: PmComplianceComparison | null }
    | PmError
    | Bad
  > {
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (!(await readablePmSite(client, person, site)))
        return { error: "not_found" };
      const found = await client.query<{
        time_zone: string;
        target: number | null;
      }>(
        `SELECT time_zone, pm_compliance_target AS target
         FROM site WHERE id=$1 AND deleted_at IS NULL`,
        [site],
      );
      const at = found.rows[0];
      if (!at) return { error: "not_found" };
      const clock = { time_zone: at.time_zone, now: new Date(now()) };
      const today = pmDay(siteToday(clock.now, clock.time_zone));
      const range = pmComplianceRange(
        { days: query.days, from: query.from, to: query.to },
        today,
      );
      if ("problem" in range) return { error: "bad_request", ...range };
      const asked = pmComplianceCompareRange(compare, range);
      if (asked && "problem" in asked)
        return { error: "bad_request", ...asked };
      const before =
        asked ?? (summarized ? pmCompliancePreviousRange(range) : null);
      // A shorter earlier month is whole by the day its successor has reached.
      const until =
        asked &&
        range.to === today &&
        asked.to - asked.from === range.to - range.from
          ? {
              day: asked.to,
              instant: matchedInstant(pmIsoDay(asked.to), clock).toISOString(),
            }
          : undefined;
      const loaded = await loadFacts(client, site, at.time_zone, {
        from: before?.from ?? range.from,
        to: range.to,
      });
      const facts = {
        range,
        today,
        target: at.target,
        filter: summarized ?? {},
        ...loaded,
      };
      const report = pmComplianceReport(facts);
      const comparison =
        before && pmComplianceComparison(facts, before, report, until);
      if (comparison && asked)
        comparison.previous.until = until?.instant ?? null;
      return { report, comparison };
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  }

  const definition = (target: number | null) => ({
    metric: t("server.pm.compliance_definition"),
    target:
      target === null
        ? null
        : t("server.pm.compliance_target_sentence", { value: target }),
    route: t("server.pm.compliance_route"),
  });

  return {
    /** The whole site, or the part `crew`, `asset`, `location` and `plan` keep. */
    async summary(person: string, site: string, query: Query) {
      const filter = groupFilterOf(query);
      if ("error" in filter) return filter;
      const found = await reportFor(person, site, query, filter, {
        from: query.compare_from,
        to: query.compare_to,
      });
      if ("error" in found) return found;
      const { report, comparison } = found;
      const { cycles, ...numbers } = report;
      return {
        ...(!pmComplianceWholeSite(filter) && { scope: "subset" as const }),
        ...numbers,
        periods: pmCompliancePeriods(report.range, cycles),
        ...(comparison && { comparison }),
        assets_with_cycles: report.assets.length,
        definition: definition(report.site.target),
      };
    },

    async cycles(person: string, site: string, query: Query) {
      const filter = filterOf(query);
      if ("error" in filter) return filter;
      const found = await reportFor(person, site, query);
      if ("error" in found) return found;
      const { report } = found;
      const target = pmComplianceWholeSite(filter) ? report.site.target : null;
      return {
        range: report.range,
        definition: definition(target),
        target,
        cycles: pmComplianceCycles(report, filter),
      };
    },

    recovery: (person: string, site: string) =>
      readPmRecovery(pool, person, site, new Date(now())),

    recoveryPlan: (person: string, site: string, weekStart: string) =>
      readPmRecoverySuggestion(pool, person, site, weekStart, new Date(now())),

    confirmRecoveryPlan: (
      person: string,
      site: string,
      weekStart: string,
      confirm: RecoveryConfirm,
    ) =>
      confirmPmRecoverySuggestion(pool, person, site, weekStart, confirm, now),

    reviewRecovery: (person: string, site: string, raw: unknown) =>
      reviewPmRecovery(pool, person, site, raw, new Date(now())),

    confirmRecovery: (person: string, site: string, raw: unknown) =>
      confirmPmRecovery(pool, person, site, raw, new Date(now())),

    async saveTarget(
      person: string,
      site: string,
      raw: unknown,
    ): Promise<{ target_percent: number | null } | PmError> {
      return withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "editSites")) return { error: "role_refused" };
        const target =
          typeof raw === "object" && raw !== null && "target_percent" in raw
            ? raw.target_percent
            : undefined;
        const problem = pmComplianceTargetProblem(target);
        if (problem)
          return { error: "bad_request", field: "target_percent", problem };
        const found = await tx.client.query<{ id: string }>(
          "SELECT id FROM site WHERE id=$1 AND deleted_at IS NULL FOR NO KEY UPDATE",
          [site],
        );
        if (!found.rows[0]) return { error: "not_found" };
        await tx.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
          person,
        ]);
        const current = await readablePmSite(tx.client, person, site);
        if (!current) return { error: "not_found" };
        if (!mayDo(current, "editSites")) return { error: "role_refused" };
        await actAs(tx, current, "editSites");
        await updateRecord(tx, "site", site, { pm_compliance_target: target });
        return { target_percent: target as number | null };
      });
    },
  };
}
