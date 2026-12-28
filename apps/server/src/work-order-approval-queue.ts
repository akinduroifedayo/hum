import { t as sessionText } from "@hum/i18n/session";
import type {
  ApprovalItem,
  ApprovalQueue,
  ApprovalQueueItem,
  TitleBy,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, siteVisibleTo } from "./access.ts";
import { withTitleBy, wordsOfOrders } from "./agent-fields.ts";
import { askingRule } from "./approval-rules.ts";
import {
  ASKERS,
  type AskedOf,
  approvalsFor,
  askedByOf,
  barredAsAsker,
  type Decider,
  decidersOf,
  EMERGENCY,
  isApprover,
  RAISED_BY,
  RAISED_BY_FROM,
  type RaisedBy,
  STARTED,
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

interface SummaryRow extends AskedOf, RaisedBy, TitleBy {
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
            ${STARTED} AS started, ${RAISED_BY}
     FROM work_order_approval a
     JOIN work_order w ON w.id = a.work_order_id
     JOIN site s ON s.id = a.site_id
     JOIN person backup ON backup.id = a.backup_person_id
     LEFT JOIN person approver ON approver.id = a.approver_person_id
     LEFT JOIN asset ON asset.id = w.asset_id
     LEFT JOIN location l ON l.id = w.location_id
     ${RAISED_BY_FROM}
     WHERE a.id = ANY ($1::uuid[])
     ORDER BY a.created_at, a.id`,
    [approvals, sessionText("session.records.unplacedAssets")],
  );
  return withTitleBy(db, rows, (row) => row.order_id);
}

const summaryOf = (row: SummaryRow) => ({
  approval_id: row.id,
  work_order: {
    id: row.order_id,
    code: row.code,
    title: row.title,
    ...(row.title_by && { title_by: row.title_by }),
  },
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
    const { available, waiting, mine } = await approvalsFor(
      db,
      site,
      reader.id,
      admin,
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
      available,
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
    const { description } = read.facts;
    const description_by =
      description === null
        ? undefined
        : (await wordsOfOrders(db, [row.order_id])).description(
            row.order_id,
            description,
          );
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
      facts: { ...read.facts, ...(description_by && { description_by }) },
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
