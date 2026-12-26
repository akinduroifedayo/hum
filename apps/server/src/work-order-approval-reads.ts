import { createHash } from "node:crypto";
import {
  type ApprovalDecision,
  type ApprovalFact,
  type ApprovalFactChange,
  type ApprovalItem,
  approvalStopsStart,
  type DecidedApproval,
  type WorkOrderApproval,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, mayDo, siteVisibleTo } from "./access.ts";
import {
  ASKERS,
  type AskedOf,
  canDecide,
  decidersOf,
} from "./approvals-waiting.ts";
import { reservedParts } from "./reserved-parts.ts";

type Db = Pool | PoolClient;

/** Someone reading approvals, with the roles they hold at the site. */
export interface ApprovalReader {
  id: string;
  held: HeldRoles;
}

/** SQL: approval `a` is the last one its work order was asked about in. */
export const LATEST = `NOT EXISTS (SELECT 1 FROM work_order_approval later
  WHERE later.work_order_id = a.work_order_id AND later.asked_order > a.asked_order)`;

export async function decisionsWhere(
  db: Db,
  where: string,
  values: readonly unknown[],
): Promise<ApprovalDecision[]> {
  const { rows } = await db.query<
    Omit<ApprovalDecision, "by" | "at" | "rule"> & {
      by_id: string;
      by_name: string;
      at: Date;
      rule_id: string;
      rule_name: string;
    }
  >(
    `SELECT d.approval_id, d.work_order_id, d.decision, d.reason, d.decided_as,
            d.own_request, d.estimated_cost::float8 AS estimated_cost,
            d.rule_id, d.rule_name, d.created_at AS at, p.id AS by_id, p.name AS by_name,
            a.started_event_id IS NOT NULL AS started_before
     FROM work_order_approval_decision d
     JOIN work_order_approval a ON a.id = d.approval_id
     JOIN person p ON p.id = d.created_by::uuid
     WHERE ${where}
     ORDER BY a.asked_order DESC`,
    [...values],
  );
  return rows.map(({ by_id, by_name, at, rule_id, rule_name, ...decided }) => ({
    ...decided,
    by: { id: by_id, name: by_name },
    at: at.toISOString(),
    rule: { id: rule_id, name: rule_name },
  }));
}

export async function decisionOn(
  db: Db,
  approval: string,
): Promise<ApprovalDecision> {
  const [decided] = await decisionsWhere(db, "d.approval_id = $1", [approval]);
  if (!decided) throw new Error(`no decision for approval ${approval}`);
  return decided;
}

/**
 * The decision that stands on each of these work orders, by work order. None
 * while an approval waits, or once the latest one has ended.
 */
export async function standingDecisions(
  db: Db,
  orders: readonly string[],
): Promise<Map<string, ApprovalDecision>> {
  const decided = await decisionsWhere(
    db,
    `a.work_order_id = ANY ($1::uuid[]) AND a.state = d.decision AND ${LATEST}`,
    [orders],
  );
  return new Map(decided.map((d) => [d.work_order_id, d]));
}

/**
 * SQL: rejected approval `a` of work order `w` can be submitted again: its
 * rule is off, or the work differs from what was decided on (rule 8).
 */
export const MAY_SUBMIT_AGAIN = `(NOT EXISTS (
    SELECT 1 FROM approval_rule r JOIN site s ON s.id = r.site_id
    WHERE r.id = a.rule_id AND r.enabled AND r.deleted_at IS NULL AND s.approval_rules_on)
  OR EXISTS (SELECT 1 FROM work_order_approval_decision d
    WHERE d.approval_id = a.id AND d.decided_on IS DISTINCT FROM hum_work_order_decided_on(w.id)))`;

/** The decided approvals these work orders show, by work order. A cancelled one shows none. */
export async function decidedApprovals(
  db: Db,
  orders: readonly string[],
  held: HeldRoles,
): Promise<Map<string, DecidedApproval>> {
  const standing = [...(await standingDecisions(db, orders)).values()];
  if (standing.length === 0) return new Map();
  const { rows } = await db.query<{ id: string; again: boolean | null }>(
    `SELECT a.id, CASE WHEN $2 AND a.state = 'rejected' AND a.started_event_id IS NULL
                       THEN ${MAY_SUBMIT_AGAIN} END AS again
     FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.id = ANY ($1::uuid[]) AND w.status <> 'cancelled'`,
    [standing.map((d) => d.approval_id), mayDo(held, "planWorkOrders")],
  );
  const shown = new Map(rows.map((row) => [row.id, row.again]));
  return new Map(
    standing.flatMap((decided) => {
      const again = shown.get(decided.approval_id);
      if (again === undefined) return [];
      return [
        [
          decided.work_order_id,
          {
            id: decided.approval_id,
            state: decided.decision,
            started_before: decided.started_before,
            rule: decided.rule,
            decided,
            submit_again:
              again === null
                ? null
                : { allowed: again, locked: again ? null : "nothing_changed" },
          },
        ] as const,
      ];
    }),
  );
}

/**
 * Keeps that Hum told this person of the rejections that stop these work
 * orders, once each, so a start they make afterwards can't pass for one made
 * before they knew (rule 7). Call it before the answer goes. The lock on the
 * approval orders it against a start that is reading who was told.
 */
export async function tellRejections(
  db: Db,
  person: string,
  orders: readonly {
    id: string;
    approval?: WorkOrderApproval | null | undefined;
  }[],
): Promise<void> {
  const stopped = orders.filter(
    ({ approval }) =>
      approval?.state !== "waiting" && approvalStopsStart(approval),
  );
  if (stopped.length > 0)
    await toldOf(
      db,
      person,
      stopped.map((order) => order.id),
    );
}

/** Whether a refused start may have told the person of a rejection. A guest reads only that it waits. */
export const approvalRefusedStart = (error: string | undefined): boolean =>
  error === "work_order_approval_rejected" ||
  error === "work_order_waiting_approval";

/** `tellRejections`, for an answer that says a work order is stopped without its approval. */
export async function toldOf(
  db: Db,
  person: string,
  orders: readonly string[],
): Promise<void> {
  await db.query(
    `INSERT INTO work_order_approval_told (approval_id, person_id)
     SELECT a.id, $2::uuid FROM work_order_approval a
     WHERE a.work_order_id = ANY ($1::uuid[]) AND a.state = 'rejected'
       AND a.started_event_id IS NULL AND ${LATEST} AND NOT hum_is_agent($2::text)
       AND NOT EXISTS (SELECT 1 FROM work_order_approval_told t
                       WHERE t.approval_id = a.id AND t.person_id = $2::uuid)
     ORDER BY a.id
     FOR KEY SHARE OF a
     ON CONFLICT DO NOTHING`,
    [orders, person],
  );
}

const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);

/** The columns behind each fact on the work order's own row. */
const COLUMNS = {
  // i18n-ignore: a column
  title: ["title"],
  // i18n-ignore: a column
  description: ["description"],
  work_type: ["work_type"],
  asset: ["asset_id"],
  location: ["location_id"],
  priority: ["priority"],
  urgency: ["urgency"],
  finish_by: ["finish_by"],
  labour_hours: [
    "estimated_hours",
    "planned_headcount",
    "labour_hours_override",
  ],
  estimated_cost: ["estimated_cost"],
} as const satisfies Record<
  Exclude<ApprovalFact, "reserved_parts">,
  readonly string[]
>;

/** The work order's version when these columns last changed. */
const changedAt = (
  versions: Record<string, number>,
  columns: readonly string[],
) => Math.max(...columns.map((column) => versions[column] ?? 1));

export interface FactsNow {
  field_versions: Record<string, number>;
  facts: ApprovalItem["facts"];
}

export async function factsNow(
  db: Db,
  site: string,
  order: string,
): Promise<FactsNow> {
  const { rows } = await db.query<
    Pick<FactsNow, "field_versions"> &
      Omit<
        ApprovalItem["facts"],
        "labour_hours" | "reserved_parts" | "finish_by"
      > & {
        finish_by: Date;
        estimated_hours: number | null;
        planned_headcount: number | null;
        labour_hours_override: number | null;
      }
  >(
    `SELECT field_versions, description, work_type, priority, urgency, finish_by,
            estimated_cost::float8 AS estimated_cost, estimated_hours::float8 AS estimated_hours,
            planned_headcount, labour_hours_override::float8 AS labour_hours_override
     FROM work_order WHERE id = $1`,
    [order],
  );
  const work = rows[0];
  if (!work) throw new Error(`no work order ${order}`);
  const {
    field_versions,
    finish_by,
    estimated_hours,
    planned_headcount,
    labour_hours_override,
    ...facts
  } = work;
  return {
    field_versions,
    facts: {
      ...facts,
      finish_by: finish_by.toISOString(),
      labour_hours: {
        estimated_hours,
        planned_headcount,
        labour_hours_override,
      },
      reserved_parts: await reservedParts(db, site, order),
    },
  };
}

/**
 * When a fact on the work order last changed, then its reserved parts, then
 * what they come to. Not the work order's own version: a readiness check or a
 * new lead moves that, and is nothing the approver decides on.
 */
export const factsVersion = ({
  field_versions,
  facts: { reserved_parts: parts },
}: FactsNow) =>
  [
    changedAt(field_versions, Object.values(COLUMNS).flat()),
    hash(parts.lines.map((l) => [l.part_id, l.name, l.quantity, l.unit])),
    hash([parts.amount, parts.unpriced]),
  ].join(".");

/** A `facts_version` this server gave, or null for any other text. */
function readFactsVersion(sent: string) {
  const [, version, lines, cost] =
    /^([1-9]\d{0,8})\.([0-9a-f]{24})\.([0-9a-f]{24})$/.exec(sent) ?? [];
  return version && lines && cost
    ? { version: Number(version), lines, cost }
    : null;
}

/**
 * The facts that changed since the person was given `sent`, with who changed
 * each and when; null when Hum never gave it.
 */
export async function changedFacts(
  db: Db,
  site: string,
  order: string,
  sent: string,
): Promise<ApprovalFactChange[] | null> {
  const seen = readFactsVersion(sent);
  if (!seen) return null;
  const now = await factsNow(db, site, order);
  const [, lines, cost] = factsVersion(now).split(".");
  const latest = Object.entries(COLUMNS).flatMap(([field, columns]) => {
    const version = changedAt(now.field_versions, columns);
    return version > seen.version
      ? [{ field: field as ApprovalFact, version }]
      : [];
  });
  const byField = await db.query<{
    version: number;
    id: string | null;
    name: string | null;
    at: Date;
  }>(
    `SELECT (e.after_value ->> 'version')::int AS version, p.id, p.name, e.created_at AS at
     FROM audit_entry e LEFT JOIN person p ON p.id::text = e.created_by
     WHERE e.table_name = 'work_order' AND e.record_id = $1
       AND (e.after_value ->> 'version')::int = ANY ($2::int[])`,
    [order, latest.map((change) => change.version)],
  );
  const made = new Map(byField.rows.map((row) => [row.version, row]));
  const changeOf = (
    field: ApprovalFact,
    entry: { id: string | null; name: string | null; at: Date } | undefined,
  ): ApprovalFactChange => ({
    field,
    by: entry?.id ? { id: entry.id, name: entry.name ?? "" } : null,
    at: (entry?.at ?? new Date()).toISOString(),
  });
  const changes = latest.map(({ field, version }) =>
    changeOf(field, made.get(version)),
  );
  if (lines === seen.lines && cost === seen.cost) return changes;
  const parts = await db.query<{
    id: string | null;
    name: string | null;
    at: Date;
  }>(
    lines === seen.lines
      ? // Only what they come to: a price moved, by a delivery or a vendor's list.
        `SELECT NULL AS id, NULL AS name, max(c.at) AS at FROM (
           SELECT updated_at AS at FROM part_site_cost WHERE site_id = $2 AND part_id = ANY ($3::uuid[])
           UNION ALL
           SELECT updated_at FROM part_vendor WHERE site_id = $2 AND part_id = ANY ($3::uuid[])) c
         WHERE $1::uuid IS NOT NULL HAVING max(c.at) IS NOT NULL`
      : `SELECT p.id, p.name, e.created_at AS at
         FROM audit_entry e LEFT JOIN person p ON p.id::text = e.created_by
         WHERE e.table_name = 'work_order_part_reservation' AND e.site_id = $2
           AND e.record_id IN (SELECT id FROM work_order_part_reservation WHERE work_order_id = $1)
           AND $3::uuid[] IS NOT NULL
         ORDER BY e.id DESC LIMIT 1`,
    [order, site, now.facts.reserved_parts.lines.map((line) => line.part_id)],
  );
  return [...changes, changeOf("reserved_parts", parts.rows[0])];
}

export interface ApprovalRecipients {
  /** Told that it waits: everyone who can decide it now, and nobody once it doesn't wait. */
  waits: string[];
  /**
   * Told what came of it: whoever raised the work order, if they can still
   * open it, and the site's Planners, but not `acted`. Nobody is on the list
   * for having sent the request it came from.
   */
  outcome: string[];
}

/** Who is told about an approval (rule 13). `acted` is who decided or reassigned it. */
export async function approvalRecipients(
  db: Db,
  approval: string,
  acted: string | null = null,
): Promise<ApprovalRecipients> {
  const { rows } = await db.query<
    AskedOf & { state: string; site_id: string; raised_by: string }
  >(
    `SELECT a.state, a.site_id, a.approver_person_id, a.approver_role, a.backup_person_id,
            a.forbid_own_request, ${ASKERS} AS askers, w.created_by AS raised_by
     FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id WHERE a.id = $1`,
    [approval],
  );
  const row = rows[0];
  if (!row) return { waits: [], outcome: [] };
  const people = await decidersOf(db, row.site_id);
  const { rows: raised } = await db.query<{ id: string }>(
    `SELECT p.id FROM person p JOIN site s ON s.id = $2
     WHERE p.id::text = $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       AND NOT hum_is_agent(p.id::text) AND ${siteVisibleTo("p.id")}`,
    [row.raised_by, row.site_id],
  );
  const planners = people.filter((p) => p.roles.includes("Planner"));
  return {
    waits:
      row.state === "waiting" ? canDecide(row, people).map((p) => p.id) : [],
    outcome: [...new Set([...raised, ...planners].map((p) => p.id))].filter(
      (id) => id !== acted,
    ),
  };
}
