import { t as sessionText } from "@hum/i18n/session";
import type {
  ApprovalItem,
  ApprovalQueue,
  ApprovalQueueItem,
  AskedBy,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, siteVisibleTo } from "./access.ts";
import { askingRule } from "./approval-rules.ts";
import {
  ASKERS,
  type AskedOf,
  barredAsAsker,
  type Decider,
  decidersOf,
  EMERGENCY,
  isApprover,
  waitingNow,
} from "./approvals-waiting.ts";
import { readSnapshot } from "./backlog.ts";
import {
  type ApprovalReader,
  decisionsWhere,
  factsNow,
  factsVersion,
} from "./work-order-approval-reads.ts";
import { readRow } from "./work-orders.ts";

type Db = Pool | PoolClient;

interface SummaryRow extends AskedOf {
  id: string;
  approver_name: string | null;
  backup_name: string;
  site_id: string;
  version: number;
  state: ApprovalItem["state"];
  end_cause: NonNullable<ApprovalItem["ended"]>["cause"] | null;
  updated_at: Date;
  rule_id: string;
  rule_name: string;
  matched: ApprovalItem["matched"];
  asked_at: Date;
  asked_order: string;
  order_id: string;
  code: string | null;
  title: string;
  asset_id: string | null;
  asset_code: string | null;
  asset_name: string | null;
  location_id: string | null;
  location_name: string | null;
  estimated_cost: number | null;
  currency: string;
  emergency: boolean;
  started: boolean;
  raised_by: string | null;
  raised_by_name: string | null;
  raised_by_agent: boolean;
  pm_id: string | null;
  pm_title: string | null;
}

async function summaries(
  db: Db,
  approvals: readonly string[],
): Promise<SummaryRow[]> {
  const { rows } = await db.query<SummaryRow>(
    `SELECT a.id, a.site_id, a.version, a.state, a.end_cause, a.updated_at,
            a.rule_id, a.rule_name, a.matched, a.created_at AS asked_at, a.asked_order,
            a.approver_person_id, approver.name AS approver_name, a.approver_role,
            a.backup_person_id, backup.name AS backup_name, a.forbid_own_request,
            ${ASKERS} AS askers, w.id AS order_id, w.code, w.title,
            asset.id AS asset_id, asset.code AS asset_code, asset.name AS asset_name,
            l.id AS location_id, hum_location_name(l, $2) AS location_name,
            w.estimated_cost::float8 AS estimated_cost, s.currency, ${EMERGENCY} AS emergency,
            EXISTS (SELECT 1 FROM work_order_event e
                    WHERE e.work_order_id = w.id AND e.to_status = 'in_progress') AS started,
            raised.id AS raised_by, raised.name AS raised_by_name,
            hum_is_agent(w.created_by) AS raised_by_agent, pm.id AS pm_id, pm.title AS pm_title
     FROM work_order_approval a
     JOIN work_order w ON w.id = a.work_order_id
     JOIN site s ON s.id = a.site_id
     JOIN person backup ON backup.id = a.backup_person_id
     LEFT JOIN person approver ON approver.id = a.approver_person_id
     LEFT JOIN asset ON asset.id = w.asset_id
     LEFT JOIN location l ON l.id = w.location_id
     LEFT JOIN person raised ON raised.id::text = w.created_by
     LEFT JOIN pm ON pm.id = w.pm_id
     WHERE a.id = ANY ($1::uuid[])
     ORDER BY a.created_at, a.id`,
    [approvals, sessionText("session.records.unplacedAssets")],
  );
  return rows;
}

function askedByOf(row: SummaryRow): AskedBy {
  if (row.raised_by && row.raised_by_name)
    return {
      kind: row.raised_by_agent ? "agent" : "person",
      id: row.raised_by,
      name: row.raised_by_name,
    };
  return row.pm_id && row.pm_title
    ? { kind: "pm", id: row.pm_id, name: row.pm_title }
    : { kind: "hum" };
}

const summaryOf = (row: SummaryRow) => ({
  approval_id: row.id,
  work_order: { id: row.order_id, code: row.code, title: row.title },
  asset:
    row.asset_id && row.asset_name !== null
      ? { id: row.asset_id, code: row.asset_code, name: row.asset_name }
      : null,
  location:
    row.location_id && row.location_name !== null
      ? { id: row.location_id, name: row.location_name }
      : null,
  asked_at: row.asked_at.toISOString(),
  asked_by: askedByOf(row),
  estimated_cost: row.estimated_cost,
  currency: row.currency,
  started: row.started
    ? row.emergency
      ? ("emergency" as const)
      : ("started" as const)
    : null,
});

function askedOf(
  row: SummaryRow,
  deciders: readonly Decider[],
): ApprovalItem["asked"] {
  const can_decide = deciders.some((person) => isApprover(row, person));
  return {
    approver: row.approver_role
      ? { kind: "role", role: row.approver_role, can_decide }
      : {
          kind: "person",
          id: row.approver_person_id ?? "",
          name: row.approver_name ?? "",
          can_decide,
        },
    backup: {
      id: row.backup_person_id,
      name: row.backup_name,
      can_decide: deciders.some((p) => p.id === row.backup_person_id),
    },
  };
}

/** Whether `Approvals` is this person's to see: someone who can be asked, or an Admin. */
async function canBeAsked(
  db: Db,
  site: string,
  person: Decider | undefined,
): Promise<boolean> {
  if (!person) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM approval_rule r JOIN site s ON s.id = r.site_id
     WHERE r.site_id = $1 AND r.enabled AND r.deleted_at IS NULL AND s.approval_rules_on
       AND ($2::uuid IN (r.approver_person_id, r.backup_person_id) OR r.approver_role = ANY ($3::text[]))
     UNION ALL
     SELECT 1 FROM work_order_approval a
     WHERE a.site_id = $1 AND a.state = 'waiting'
       AND ($2::uuid IN (a.approver_person_id, a.backup_person_id) OR a.approver_role = ANY ($3::text[]))
     LIMIT 1`,
    [site, person.id, person.roles],
  );
  return rows.length > 0;
}

export function approvalQueue(
  pool: Pool,
  site: string,
  reader: ApprovalReader,
  scope: ApprovalQueue["scope"],
): Promise<ApprovalQueue | { error: "role_refused" }> {
  const admin = mayDo(reader.held, "setUpApprovalRules");
  if (scope === "everyone" && !admin)
    return Promise.resolve({ error: "role_refused" });
  return readSnapshot(pool, async (db) => {
    const people = await decidersOf(db, site);
    const me = people.find((person) => person.id === reader.id);
    const waiting = await waitingNow(db, { site });
    const mine = waiting.filter(
      ({ deciders }) =>
        deciders.some((person) => person.id === reader.id) ||
        (admin && deciders.length === 0),
    );
    const shown = scope === "me" ? mine : waiting;
    const rows = new Map(
      (
        await summaries(
          db,
          shown.map(({ approval }) => approval.id),
        )
      ).map((row) => [row.id, row]),
    );
    return {
      scope,
      available: admin || (await canBeAsked(db, site, me)),
      may_see_everyone: admin,
      count: mine.length,
      oldest_asked_at: mine[0]?.approval.asked_at ?? null,
      items: shown.flatMap(({ approval, deciders }): ApprovalQueueItem[] => {
        const row = rows.get(approval.id);
        if (!row) return [];
        return [
          {
            ...summaryOf(row),
            waits_for: approval.waits_for,
            backup: approval.backup,
            waits_for_me: deciders.some((person) => person.id === reader.id),
          },
        ];
      }),
    };
  });
}

export function approvalItem(
  pool: Pool,
  id: string,
  reader: ApprovalReader,
): Promise<ApprovalItem | { error: "not_found" | "role_refused" }> {
  return readSnapshot(pool, async (db) => {
    const [row] = await summaries(db, [id]);
    if (!row) return { error: "not_found" };
    const people = await decidersOf(db, row.site_id);
    const me = people.find((person) => person.id === reader.id);
    const admin = mayDo(reader.held, "setUpApprovalRules");
    const as = !me
      ? null
      : isApprover(row, me)
        ? "approver"
        : me.id === row.backup_person_id
          ? "backup"
          : null;
    if (!as && !admin) return { error: "role_refused" };
    const waits = row.state === "waiting";
    const now = waits
      ? (await waitingNow(db, { orders: [row.order_id] }))[0]
      : undefined;
    const read = await factsNow(db, row.site_id, row.order_id);
    const { rows: ended } = await db.query<{ id: string; name: string }>(
      `SELECT p.id, p.name FROM work_order_approval a JOIN person p ON p.id::text = a.updated_by
       WHERE a.id = $1 AND a.state = 'ended'`,
      [id],
    );
    const decisions = await decisionsWhere(
      db,
      "d.work_order_id = $1 AND a.asked_order <= $2",
      [row.order_id, row.asked_order],
    );
    const deciders = now?.deciders ?? [];
    const mayDecide = deciders.some((p) => p.id === reader.id);
    const next =
      admin && waits ? await askingRule(db, row.site_id, row.rule_id) : null;
    return {
      ...summaryOf(row),
      version: row.version,
      facts_version: factsVersion(read),
      state: row.state,
      emergency: row.emergency,
      asked: askedOf(row, deciders),
      waits_for: now?.approval.waits_for ?? null,
      backup: now?.approval.backup ?? null,
      waits_for_me: mayDecide,
      facts: read.facts,
      rule: { id: row.rule_id, name: row.rule_name },
      matched: row.matched,
      readiness: (await readRow(db, row.order_id)).readiness,
      you: {
        may_decide: mayDecide,
        as,
        own_request: row.askers.includes(reader.id),
        barred_own_request: as !== null && barredAsAsker(row, reader.id),
      },
      reassign:
        admin && waits
          ? {
              people: people
                .filter((p) => mayTakeOver(row, p))
                .map(({ id, name }) => ({ id, name })),
              rule: next && {
                id: next.id,
                name: next.name,
                approver: next.approver,
              },
            }
          : null,
      decided: decisions.find((d) => d.approval_id === id) ?? null,
      ended: row.end_cause
        ? {
            cause: row.end_cause,
            by: ended[0] ?? null,
            at: row.updated_at.toISOString(),
          }
        : null,
      history: decisions.filter((d) => d.approval_id !== id),
    };
  });
}

const mayTakeOver = (asked: AskedOf, person: Decider) =>
  !isApprover(asked, person) &&
  person.id !== asked.backup_person_id &&
  !barredAsAsker(asked, person.id);

export async function approvalSite(
  db: Db,
  person: string,
  approval: string,
): Promise<string | null> {
  const { rows } = await db.query<{ site_id: string }>(
    `SELECT a.site_id FROM work_order_approval a
     JOIN work_order w ON w.id = a.work_order_id JOIN site s ON s.id = a.site_id
     WHERE a.id = $2 AND w.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
    [person, approval],
  );
  return rows[0]?.site_id ?? null;
}
