import { t } from "@hum/i18n/server";
import {
  type AgentKind,
  agentHolds,
  agentTextFields,
  GRANT_ACTIONS,
  type GrantAction,
  grantNeeds,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, heldAt, mayDo, rolesOf } from "./access.ts";
import {
  type AllowedWrite,
  GRANT_CHECKS,
  type GrantCheck,
  WRITES_ALLOWED,
} from "./agent-policy.ts";
import { ROUTE_RULES, type RouteRule } from "./permissions.ts";
import type { RouteGate } from "./route-gate.ts";

/**
 * What would change at one site if writes by outside programs moved to human
 * review (#1801, decision #1792). It reads the site's own grants and keys and
 * changes nothing. The routes and grants are the ones `agent-policy.ts`
 * enforces.
 *
 * It is made to be pasted into a support thread, so it holds IDs, codes,
 * counts and times only: never a name, an email, a key or its last four
 * characters, or anything a person or program wrote. An agent's own ID stands
 * for it, because an Admin of the site can look it up and nobody else can.
 */

/** When an answer is given, and what the caller then finds. `status` is null where none is decided. */
interface Answer {
  when:
    | "always"
    | "under_grant"
    | "under_signed_approval"
    | "otherwise"
    | "short_export"
    | "long_export"
    | "proposal_aware_client"
    | "other_client";
  status: number | null;
  result:
    | "written"
    | "waits_for_review"
    | "refused_nothing_written"
    | "file"
    | "export_started"
    | "sent"
    | "recorded"
    | "checked_only";
}

type Change = "direct_write_ends" | "none" | "unsettled";

const SIGNED_READING = {
  when: "under_signed_approval",
  status: 200,
  result: "written",
} as const;
const WAITS = { status: 202, result: "waits_for_review" } as const;
const REVIEWED: readonly Answer[] = [
  { when: "proposal_aware_client", ...WAITS },
  { when: "other_client", status: null, result: "refused_nothing_written" },
];

interface RoutePlan {
  /** Its operations in `specs/hum-ai-routes.csv`, or the reason it has none. */
  operations: readonly string[];
  infrastructure?:
    | "mcp_transport"
    | "machine_ingestion"
    | "machine_test_transport"
    | "machine_heartbeat_transport"
    | "sync_download";
  tool?: string;
  /** The grants that let it write at once today, and where that is asked. */
  direct?: { check: GrantCheck; grants: readonly GrantAction[] };
  /** What waits for a person even under those grants: a field, or a decision. */
  always_waits?: readonly string[];
  today: readonly Answer[];
  /** Null when the specs don't settle it. */
  after: readonly Answer[] | null;
  change: Change;
  note: () => string;
}

const granted = (
  operations: readonly string[],
  tool: string,
  check: GrantCheck,
  grants: readonly GrantAction[] = GRANT_CHECKS[check],
  always_waits: readonly string[] = [],
): RoutePlan => ({
  operations,
  tool,
  direct: { check, grants },
  always_waits,
  today: [
    { when: "under_grant", status: 200, result: "written" },
    { when: "otherwise", ...WAITS },
  ],
  after: REVIEWED,
  change: "direct_write_ends",
  note: () => t("server.outsideWrites.note.granted"),
});

const move = (operation: string) =>
  granted([operation], "propose_work_order_status", "work_order_status");

const unchanged = (today: readonly Answer[]) =>
  ({ today, after: today, change: "none" }) as const;
const unsettled = (today: readonly Answer[]) =>
  ({ today, after: null, change: "unsettled" }) as const;

/** Every write a key may make. One added to the policy and not here doesn't compile. */
export const ROUTE_PLANS: Record<AllowedWrite, RoutePlan> = {
  "POST /api/sites/:siteId/work-orders": {
    operations: ["OP-142", "OP-033"],
    tool: "propose_work_order",
    ...unchanged([{ when: "always", ...WAITS }]),
    note: () => t("server.outsideWrites.note.alwaysWaits"),
  },
  "PATCH /api/work-orders/:id": granted(
    ["OP-143", "OP-051", "OP-052", "OP-049", "OP-050"],
    "propose_work_order_changes",
    "work_order_fields",
    ["planWorkOrders", "editWorkOrders"],
    agentTextFields,
  ),
  "POST /api/work-orders/:id/priority": granted(
    ["OP-144"],
    "propose_priority",
    "work_order_fields",
    ["overridePriority"],
  ),
  "POST /api/work-orders/:id/plan": move("OP-460"),
  "POST /api/work-orders/:id/schedule": move("OP-048"),
  "POST /api/work-orders/:id/start": move("OP-147"),
  "POST /api/work-orders/:id/complete": move("OP-040"),
  "POST /api/work-orders/:id/close": move("OP-044"),
  "POST /api/work-orders/:id/back": move("OP-461"),
  "POST /api/work-orders/:id/cancel": move("OP-150"),
  "POST /api/work-orders/:id/reopen": move("OP-151"),
  "POST /api/work-orders/:id/hold": move("OP-148"),
  "POST /api/work-orders/:id/resume": move("OP-149"),
  "POST /api/sites/:siteId/assets": granted(
    ["OP-118"],
    "propose_asset",
    "new_asset_or_location",
  ),
  "PATCH /api/assets/:id": granted(
    ["OP-119"],
    "propose_asset_changes",
    "asset_or_location_fields",
  ),
  "POST /api/sites/:siteId/locations": granted(
    ["OP-121"],
    "propose_location",
    "new_asset_or_location",
  ),
  "PATCH /api/locations/:id": granted(
    ["OP-122"],
    "propose_location_changes",
    "asset_or_location_fields",
  ),
  "POST /api/requests/:id/decision": granted(
    ["OP-014", "OP-015", "OP-016", "OP-589"],
    "propose_triage",
    "triage",
    GRANT_CHECKS.triage,
    ["approve"],
  ),
  "POST /api/sites/:siteId/requests": granted(
    ["OP-013"],
    "propose_request",
    "new_request",
  ),
  "POST /api/sites/:siteId/meters/:id/readings": {
    ...granted(
      ["OP-159", "OP-676"],
      "propose_meter_reading submit_fixed_meter_reading",
      "meter_reading",
    ),
    today: [
      SIGNED_READING,
      { when: "under_grant", status: 200, result: "written" },
      { when: "otherwise", ...WAITS },
    ],
    after: [SIGNED_READING, ...REVIEWED],
  },
  "POST /api/work-orders/:id/comments": granted(
    ["OP-135"],
    "propose_work_order_comment",
    "work_order_comment",
  ),
  "PATCH /api/work-orders/:id/comments/:commentId": granted(
    ["OP-136"],
    "propose_work_order_comment_edit",
    "work_order_comment",
  ),
  "POST /api/work-orders/:id/comments/:commentId/withdraw": {
    operations: ["OP-138"],
    tool: "withdraw_work_order_comment",
    today: [{ when: "always", status: 200, result: "written" }],
    after: REVIEWED,
    change: "direct_write_ends",
    note: () => t("server.outsideWrites.note.withdrawal"),
  },
  "POST /api/sites/:siteId/audit/exports": {
    operations: ["OP-436"],
    ...unsettled([
      { when: "short_export", status: 200, result: "file" },
      { when: "long_export", status: 202, result: "export_started" },
    ]),
    note: () => t("server.outsideWrites.note.trustedAction"),
  },
  "POST /api/sites/:siteId/labels": {
    operations: ["OP-130"],
    ...unsettled([{ when: "always", status: 200, result: "file" }]),
    note: () => t("server.outsideWrites.note.trustedAction"),
  },
  "POST /api/sites/:siteId/machine-events/:feedId": {
    operations: [],
    infrastructure: "machine_ingestion",
    ...unsettled([{ when: "always", status: 200, result: "recorded" }]),
    note: () => t("server.outsideWrites.note.machine"),
  },
  "POST /api/sites/:siteId/machine-events/:feedId/test": {
    operations: [],
    infrastructure: "machine_test_transport",
    ...unsettled([{ when: "always", status: 200, result: "checked_only" }]),
    note: () => t("server.outsideWrites.note.machine"),
  },
  "POST /api/sites/:siteId/machine-events/:feedId/heartbeat": {
    operations: [],
    infrastructure: "machine_heartbeat_transport",
    ...unsettled([{ when: "always", status: 200, result: "recorded" }]),
    note: () => t("server.outsideWrites.note.machine"),
  },
  "POST /api/sync/pull": {
    operations: [],
    infrastructure: "sync_download",
    ...unchanged([{ when: "always", status: 200, result: "sent" }]),
    note: () => t("server.outsideWrites.note.syncPull"),
  },
  "POST /api/mcp": {
    operations: [],
    infrastructure: "mcp_transport",
    ...unchanged([{ when: "always", status: 200, result: "sent" }]),
    note: () => t("server.outsideWrites.note.mcp"),
  },
};

// i18n-ignore: a route
const WITHDRAW = "POST /api/work-orders/:id/comments/:commentId/withdraw";
const MACHINE_ROUTES: ReadonlySet<AllowedWrite> = new Set<AllowedWrite>([
  // i18n-ignore: a route
  "POST /api/sites/:siteId/machine-events/:feedId",
  // i18n-ignore: a route
  "POST /api/sites/:siteId/machine-events/:feedId/test",
  // i18n-ignore: a route
  "POST /api/sites/:siteId/machine-events/:feedId/heartbeat",
]);

/** Why a program can't write this way today, whatever a migration does. */
export type NoEffect =
  | "role_not_held"
  | "read_only"
  | "key_missing"
  | "key_revoked"
  | "off_since_restore"
  | "person_access_ended"
  | "agent_access_ended"
  | "webhook_account";

/** What Hum holds about one program at the site. */
export interface ProgramFacts {
  id: string;
  kind: AgentKind | "webhook";
  /** Its recorded roles here, also while its access is ended. */
  held: HeldRoles;
  access_ended: boolean;
  person_access_ended: boolean;
  read_only: boolean;
  /** A restore switched it off and no new key has been issued since. */
  off_since_restore: boolean;
  grants: readonly GrantAction[];
  keys: readonly {
    id: string;
    live: boolean;
    last_used_at: Date | null;
    fixed_reading_only?: boolean;
  }[];
  /** Sends for a machine feed here: one that is there at all, and one that is on. */
  feed: { there: boolean; on: boolean };
  /** Writes the audit trail holds at this site, by the grants each one used together. */
  written: readonly { actions: string[]; writes: number; last_at: Date }[];
  comments: { standing: number; withdrawn: number };
}

/** Whether the program has a role that counts here; without one, this site's Admins can't open it. */
const belongs = ({ held }: ProgramFacts) =>
  held.company !== null || held.site.length > 0;

/** Why every call it makes is refused, as `agents.authenticate` decides it. */
function keyRefused(p: ProgramFacts): NoEffect[] {
  const reasons: NoEffect[] = [];
  if (p.kind === "webhook") reasons.push("webhook_account");
  if (p.access_ended) reasons.push("agent_access_ended");
  if (p.person_access_ended) reasons.push("person_access_ended");
  const legacyKeys = p.keys.filter((k) => !k.fixed_reading_only);
  if (!legacyKeys.some((k) => k.live)) {
    reasons.push(legacyKeys.length > 0 ? "key_revoked" : "key_missing");
    if (p.off_since_restore) reasons.push("off_since_restore");
  }
  return reasons;
}

/** Why it can't make a write that needs `holds`. */
function noEffect(p: ProgramFacts, holds: boolean): NoEffect[] {
  // Its grant is the site's own record; the rest is for those who can open it.
  if (!belongs(p)) return ["role_not_held"];
  return [
    ...(holds ? [] : (["role_not_held"] as const)),
    ...(p.read_only ? (["read_only"] as const) : []),
    ...keyRefused(p),
  ];
}

function roleAllows(held: HeldRoles, route: AllowedWrite): boolean {
  const rule: RouteRule = ROUTE_RULES[route];
  if (rule.kind === "action") return mayDo(held, rule.action);
  return rule.kind === "anyOf" && mayDo(held, rule.actions);
}

/** Calls it can make today whose answer after migration the specs leave open. */
function unsettledCalls(p: ProgramFacts): AllowedWrite[] {
  if (keyRefused(p).length > 0) return [];
  return WRITES_ALLOWED.filter((route) => {
    if (ROUTE_PLANS[route].change !== "unsettled") return false;
    if (!roleAllows(p.held, route)) return false;
    if (!MACHINE_ROUTES.has(route)) return true;
    if (p.kind !== "integration" || p.read_only) return false;
    return route.endsWith("/test") ? p.feed.there : p.feed.on;
  });
}

const sum = (counts: readonly number[]) => counts.reduce((a, b) => a + b, 0);

/** The preview itself, from what was read: no I/O. */
export function outsideWritePreview(
  siteId: string,
  at: Date,
  programs: readonly ProgramFacts[],
) {
  const routes = WRITES_ALLOWED.map((route) => {
    const plan = ROUTE_PLANS[route];
    const [method = "", path = ""] = route.split(" ");
    return {
      method,
      path,
      operations: plan.operations,
      infrastructure: plan.infrastructure ?? null,
      mcp_tool: plan.tool ?? null,
      grant_check: plan.direct?.check ?? null,
      grants: plan.direct?.grants ?? [],
      always_waits: plan.always_waits ?? [],
      today: plan.today,
      after: plan.after,
      change: plan.change,
      note: plan.note(),
    };
  });
  const routesFor = (check: GrantCheck, action?: GrantAction) =>
    WRITES_ALLOWED.filter((route) => {
      const direct = ROUTE_PLANS[route].direct;
      return (
        direct?.check === check && (!action || direct.grants.includes(action))
      );
    });
  const checks = (Object.keys(GRANT_CHECKS) as GrantCheck[]).map((check) => ({
    check,
    grants: GRANT_CHECKS[check],
    routes: routesFor(check),
  }));

  const grants = programs.flatMap((p) =>
    p.grants.map((action) => {
      const reasons = noEffect(p, agentHolds(p.held, grantNeeds(action)));
      const used = p.written.filter((w) => w.actions.includes(action));
      const counted = checks.filter((c) =>
        (c.grants as readonly GrantAction[]).includes(action),
      );
      return {
        agent: p.id,
        site: siteId,
        grant: action,
        checks: counted.map((c) => c.check),
        // A status grant writes only the moves its roles may make.
        routes: counted
          .flatMap((c) => routesFor(c.check, action))
          .filter((route) => roleAllows(p.held, route)),
        reasons,
        recorded_writes: sum(used.map((w) => w.writes)),
        last_recorded_write:
          used
            .map((w) => w.last_at.toISOString())
            .sort()
            .at(-1) ?? null,
      };
    }),
  );
  const inEffect = grants
    .filter((g) => g.reasons.length === 0)
    .map(({ reasons: _, ...grant }) => grant);
  const withoutEffect = grants
    .filter((g) => g.reasons.length > 0)
    .map(({ agent, site, grant, checks, reasons }) => ({
      agent,
      site,
      grant,
      checks,
      reasons,
    }));

  const here = programs.filter((p) => belongs(p) && p.kind !== "webhook");
  const withdrawals = here.map((p) => ({
    agent: p.id,
    has_grants: p.grants.length > 0,
    reasons: noEffect(p, roleAllows(p.held, WITHDRAW)),
    comments_it_could_withdraw: p.comments.standing,
    recorded_withdrawals: p.comments.withdrawn,
  }));
  const mayWithdraw = withdrawals
    .filter((w) => w.reasons.length === 0)
    .map(({ reasons: _, ...withdrawal }) => withdrawal);

  const keys = here.flatMap((p) => {
    const changes = [
      ...(inEffect.some((g) => g.agent === p.id) ? ["direct_writes"] : []),
      ...(mayWithdraw.some((w) => w.agent === p.id) ? ["withdrawal"] : []),
    ];
    const open = unsettledCalls(p);
    return p.keys
      .filter((k) => k.live)
      .map((k) => ({
        key: k.id,
        agent: p.id,
        kind: p.kind,
        origin: "uncertain",
        affected: !k.fixed_reading_only && changes.length > 0,
        changes: k.fixed_reading_only ? [] : changes,
        unsettled: k.fixed_reading_only ? [] : open,
        ...(k.fixed_reading_only ? { fixed_reading_only: true } : {}),
        last_used_at: k.last_used_at?.toISOString() ?? null,
      }));
  });

  const count = (change: Change) =>
    routes.filter((r) => r.change === change).length;
  const affected = new Set([
    ...inEffect.map((g) => g.agent),
    ...mayWithdraw.map((w) => w.agent),
  ]);
  const notRecorded = "not_recorded";
  return {
    site: siteId,
    made_at: at.toISOString(),
    about: t("server.outsideWrites.about"),
    notice: {
      days: 90,
      issued: false,
      clock_started: false,
      note: t("server.outsideWrites.notice"),
    },
    counts: {
      routes: routes.length,
      routes_that_change: count("direct_write_ends"),
      routes_unchanged: count("none"),
      routes_unsettled: count("unsettled"),
      grant_checks: checks.length,
      grants_in_effect: inEffect.length,
      grants_without_effect: withoutEffect.length,
      agents_affected: affected.size,
      agents_that_can_withdraw: mayWithdraw.length,
      live_keys: keys.length,
      live_keys_affected: keys.filter((k) => k.affected).length,
    },
    routes,
    grant_checks: checks,
    grants: { in_effect: inEffect, without_effect: withoutEffect },
    withdrawal: {
      operation: ROUTE_PLANS[WITHDRAW].operations[0],
      grant_check: null,
      note: t("server.outsideWrites.note.withdrawal"),
      agents: mayWithdraw,
      refused_today: withdrawals
        .filter((w) => w.reasons.length > 0)
        .map(({ agent, reasons }) => ({ agent, reasons })),
    },
    keys: { note: t("server.outsideWrites.keys"), live: keys },
    impact: {
      data: {
        // What the affected programs can write at once today.
        calls: [
          ...new Set([
            ...inEffect.flatMap((g) => g.routes),
            ...(mayWithdraw.length > 0 ? [WITHDRAW] : []),
          ]),
        ],
        // A write under two grants is one write.
        recorded_writes_under_grants: sum(
          programs.flatMap((p) =>
            p.written
              .filter((w) =>
                inEffect.some(
                  (g) => g.agent === p.id && w.actions.includes(g.grant),
                ),
              )
              .map((w) => w.writes),
          ),
        ),
        comments_they_could_withdraw: sum(
          mayWithdraw.map((w) => w.comments_it_could_withdraw),
        ),
      },
      destinations: {
        where_programs_send_data: notRecorded,
        note: t("server.outsideWrites.destinations"),
      },
      capabilities: {
        direct_writes_that_end: GRANT_ACTIONS.filter((action) =>
          inEffect.some((g) => g.grant === action),
        ),
        immediate_withdrawal_ends: mayWithdraw.length > 0,
      },
      expected_usage: {
        future_writes: notRecorded,
        review_time: notRecorded,
        clients_that_understand_proposals: notRecorded,
        note: t("server.outsideWrites.usage"),
      },
      restrictions: {
        read_only_agents: here.filter((p) => p.read_only).length,
        note: t("server.outsideWrites.restrictions"),
      },
    },
  };
}

export type OutsideWritePreview = ReturnType<typeof outsideWritePreview>;

/** Runs `work` on one snapshot of the database, in which PostgreSQL refuses any write. */
export async function onReadOnlySnapshot<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Every program with a role or a live grant at the site. Selects no name, hash, ending or text. */
async function programsAt(
  client: PoolClient,
  siteId: string,
): Promise<ProgramFacts[]> {
  const { rows } = await client.query<
    Omit<ProgramFacts, "held" | "grants" | "keys" | "feed" | "written"> & {
      grants: string[];
      feed_there: boolean;
      feed_on: boolean;
    }
  >(
    `SELECT a.id, a.kind,
            p.access_ended_at IS NOT NULL OR p.deleted_at IS NOT NULL AS access_ended,
            f.access_ended_at IS NOT NULL AS person_access_ended,
            a.read_only_at IS NOT NULL AS read_only,
            EXISTS (SELECT 1 FROM restore_off o WHERE o.kind = 'agent'
                    AND o.record_id = a.id AND o.settled_at IS NULL) AS off_since_restore,
            ARRAY(SELECT g.action FROM agent_grant g
                  WHERE g.agent_id = a.id AND g.site_id = s.id AND g.deleted_at IS NULL) AS grants,
            EXISTS (SELECT 1 FROM machine_feed m WHERE m.sender_id = a.id
                    AND m.site_id = s.id AND m.deleted_at IS NULL) AS feed_there,
            EXISTS (SELECT 1 FROM machine_feed m WHERE m.sender_id = a.id
                    AND m.site_id = s.id AND m.deleted_at IS NULL AND m.state = 'on') AS feed_on,
            (SELECT json_build_object(
               'standing', count(*) FILTER (WHERE NOT gone AND shown),
               'withdrawn', count(*) FILTER (WHERE gone))
             FROM (SELECT w.undone_at IS NULL AS shown,
                     EXISTS (SELECT 1 FROM comment_version v
                             WHERE v.comment_id = c.id AND v.kind = 'withdraw') AS gone
                   FROM comment c JOIN work_order w ON w.id = c.work_order_id
                   WHERE c.site_id = s.id AND c.created_by = a.id::text) own) AS comments
     FROM site s
     JOIN agent a ON a.organisation_id = s.organisation_id
     JOIN person p ON p.id = a.id
     LEFT JOIN person f ON f.id = a.acts_for_id
     WHERE s.id = $1
       AND (p.company_role IS NOT NULL
            OR EXISTS (SELECT 1 FROM site_member m WHERE m.site_id = s.id
                       AND m.person_id = a.id::text AND m.deleted_at IS NULL
                       AND cardinality(m.roles) > 0)
            OR EXISTS (SELECT 1 FROM agent_grant g WHERE g.agent_id = a.id
                       AND g.site_id = s.id AND g.deleted_at IS NULL))
     ORDER BY a.id`,
    [siteId],
  );
  const ids = rows.map((r) => r.id);
  const roles = await rolesOf(client, ids);
  const keys = await client.query<{
    agent_id: string;
    id: string;
    live: boolean;
    last_used_at: Date | null;
    fixed_reading_only: boolean;
  }>(
    `SELECT agent_id, id, revoked_at IS NULL AND deleted_at IS NULL AS live, last_used_at, fixed_reading_only
     FROM agent_key WHERE agent_id = ANY($1::uuid[]) ORDER BY created_at, id`,
    [ids],
  );
  // One write is one transaction, whatever it touched on the way.
  const written = await client.query<{
    agent_id: string;
    actions: string[];
    writes: number;
    last_at: Date;
  }>(
    `SELECT agent_id, actions, count(*)::int AS writes, max(at) AS last_at
     FROM (SELECT e.created_by AS agent_id, max(e.created_at) AS at,
                  array_agg(DISTINCT used.action ORDER BY used.action) AS actions
           FROM audit_entry e CROSS JOIN LATERAL unnest(e.grant_actions) AS used (action)
           WHERE e.created_by = ANY($1::text[]) AND e.grant_actions IS NOT NULL
             AND e.site_id = $2
           GROUP BY e.created_by, e.sync_txid, hum_sync_era(e.sync_seq)) write
     GROUP BY agent_id, actions`,
    [ids, siteId],
  );
  return rows.map(({ feed_there, feed_on, grants, ...row }) => {
    const own = roles.get(row.id);
    return {
      ...row,
      held: own
        ? heldAt({ ...own, ended: false }, siteId)
        : { company: null, site: [] },
      grants: GRANT_ACTIONS.filter((a) => grants.includes(a)),
      keys: keys.rows
        .filter((k) => k.agent_id === row.id)
        .map(({ agent_id: _, ...key }) => key),
      feed: { there: feed_there, on: feed_on },
      written: written.rows.filter((w) => w.agent_id === row.id),
    };
  });
}

export interface OutsideWritePreviewService {
  /** The route gate has checked that the caller is an Admin of the site. */
  read(siteId: string): Promise<OutsideWritePreview>;
}

export function createOutsideWritePreview({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}): OutsideWritePreviewService {
  return {
    async read(siteId) {
      const programs = await onReadOnlySnapshot(pool, (client) =>
        programsAt(client, siteId),
      );
      return outsideWritePreview(siteId, new Date(now()), programs);
    },
  };
}

export function mountOutsideWritePreview(
  gate: RouteGate,
  preview: OutsideWritePreviewService,
) {
  gate.get(
    "/api/sites/:siteId/outside-write-preview",
    async (c, { siteId }) => {
      c.header("Cache-Control", "no-store");
      return c.json(await preview.read(siteId));
    },
  );
}
