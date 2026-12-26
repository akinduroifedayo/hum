import { recordText } from "@hum/i18n/session";
import {
  approvalRoles,
  type Role,
  type SimilarFix,
  type Urgency,
  type WorkOrderCost,
  type WorkOrderLabour,
  type WorkType,
} from "@hum/session";
import type { Pool } from "pg";
import { heldList, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import type { LabourService } from "./labour.ts";
import type { WorkOrdersService } from "./work-orders.ts";

/** A record a fact was read from, for the reader to open. */
export interface EvidenceSource {
  kind: "work_order" | "approval" | "request" | "pm";
  id: string;
  code: string | null;
}

interface Named {
  id: string;
  code: string | null;
  name: string;
}

/**
 * What an earlier work order cost, in the kinds this reader may see. An amount
 * is null when nothing priced is on record, which isn't the same as costing 0.
 */
export interface EvidenceCost {
  currency: string;
  total: string | null;
  /** Labour and other cost rule 7: `total` leaves labour out, and `labour` is absent. */
  excludes_labour: boolean;
  labour?: string | null;
  parts: string | null;
  services: string | null;
  other: string | null;
  /** Kinds with time or parts on record that have no price, so `total` is too low. */
  unpriced: ("labour" | "parts")[];
}

export interface SimilarWork extends Omit<SimilarFix, "worked_ms"> {
  /** Null when no finished time is on record. */
  worked_ms: number | null;
  cost: EvidenceCost;
  source: EvidenceSource;
}

/** What an approver goes by (Approval rule 10): facts from Hum's records and the records they came from. */
export interface ApprovalEvidence {
  approval_id: string;
  state: "waiting" | "approved" | "rejected";
  /** Why this person reads it. `own_request`: they're asked, but the rule leaves it to someone else. */
  reader: "approver" | "backup" | "own_request" | "admin";
  what: {
    title: string;
    work_type: WorkType;
    urgency: Urgency;
    finish_by: string | null;
    asset: Named | null;
    location: Named;
    /** Null for none, never 0. */
    estimated_cost: number | null;
    currency: string;
    source: EvidenceSource;
  };
  why: {
    /** The planner's own words. */
    description: string | null;
    rule: { id: string; name: string };
    asked_at: string;
    /** Null when no person or agent raised it. */
    raised_by: { id: string; name: string } | null;
    /** The approval, then the request and the PM the work came from, if any. */
    sources: EvidenceSource[];
  };
  similar: SimilarWork[];
}

export interface ApprovalEvidenceError {
  error:
    | "not_found"
    | "role_refused"
    | "approval_needs_person"
    | "approval_not_asked"
    | "approval_ended";
}

/** The whole answer with AI off: the same facts, and no brief (AI rule 13). */
export interface ApprovalEvidenceAnswer {
  evidence: ApprovalEvidence;
  brief: null;
}

interface Row {
  state: ApprovalEvidence["state"] | "ended";
  asked_at: Date;
  rule_id: string;
  rule_name: string;
  approver_person_id: string | null;
  approver_role: Role | null;
  backup_person_id: string;
  forbid_own_request: boolean;
  own_request: boolean;
  site_id: string;
  currency: string;
  work_order_id: string;
  code: string;
  title: string;
  description: string | null;
  work_type: WorkType;
  urgency: Urgency;
  finish_by: Date | null;
  estimated_cost: number | null;
  asset_id: string | null;
  asset_code: string | null;
  asset_name: string | null;
  location_id: string;
  location_code: string | null;
  location_name: string;
  location_message_key: string | null;
  raised_by_id: string | null;
  raised_by_name: string | null;
  request_id: string | null;
  pm_id: string | null;
  pm_code: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isZero = (amount: string) => Number(amount) === 0;

/**
 * Whether time has no price. An Admin is told "No rate" outright. Anyone else
 * can't be, so for them time that cost nothing has none, unless a rate they
 * may see shows it only rounded to nothing.
 */
const unpricedTime = ({
  cost,
  ms,
  rate,
  no_rate,
}: WorkOrderLabour["lines"][number]) =>
  cost == null || (no_rate ?? (ms > 0 && isZero(cost) && isZero(rate ?? "0")));

/** A work order's cost as Hum already works it out, with what it can't price said apart. */
function costOf(
  cost: WorkOrderCost,
  labour: WorkOrderLabour | null,
  unpricedStock: number,
  partsNamed: boolean,
): EvidenceCost {
  const time = labour?.lines ?? [];
  const priced = {
    labour: time.some((line) => !unpricedTime(line)),
    parts: cost.parts.lines > unpricedStock,
    services: cost.services.lines > 0,
    other: cost.other.lines > 0,
  };
  const unpriced: EvidenceCost["unpriced"] = [];
  if (time.some(unpricedTime)) unpriced.push("labour");
  if (unpricedStock > 0 || (partsNamed && cost.parts.lines === 0))
    unpriced.push("parts");
  return {
    currency: cost.currency,
    total: Object.values(priced).some(Boolean) ? cost.total : null,
    excludes_labour: cost.excludes_labour,
    ...(!cost.excludes_labour && {
      labour: priced.labour ? (cost.labour.amount ?? null) : null,
    }),
    parts: priced.parts ? cost.parts.amount : null,
    services: priced.services ? cost.services.amount : null,
    other: priced.other ? cost.other.amount : null,
    unpriced,
  };
}

/**
 * Reads what an approver goes by (#1492, Approval rule 10): the work, why it is
 * asked for, and what similar past work took and cost. Everything is read as
 * that person may see it now, and nothing is written.
 */
export function createApprovalEvidenceService({
  pool,
  similarFixes,
  labour,
}: {
  pool: Pool;
  similarFixes: WorkOrdersService["similarFixes"];
  labour: Pick<LabourService, "cost" | "workOrder">;
}) {
  async function readerOf(
    person: string,
    row: Row,
  ): Promise<ApprovalEvidence["reader"] | ApprovalEvidenceError> {
    const held = await rolesAt(pool, person, row.site_id);
    if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
    const roles = heldList(held);
    const isApprover =
      row.approver_person_id === person ||
      (row.approver_role !== null && roles.includes(row.approver_role));
    if (isApprover || row.backup_person_id === person) {
      if (!roles.some((role) => approvalRoles.includes(role)))
        return { error: "role_refused" };
      if (row.own_request && row.forbid_own_request) return "own_request";
      return isApprover ? "approver" : "backup";
    }
    return mayDo(held, "setUpApprovalRules")
      ? "admin"
      : { error: "approval_not_asked" };
  }

  /** How many of these stock lines Hum recorded with no cost, unlike a cost of 0. */
  async function unpricedStockIn({ part_lines = [] }: WorkOrderCost) {
    if (part_lines.length === 0) return 0;
    const { rowCount } = await pool.query(
      "SELECT 1 FROM part_movement WHERE id = ANY ($1::uuid[]) AND no_cost",
      [part_lines.map((line) => line.id)],
    );
    return rowCount ?? 0;
  }

  async function similarTo(
    person: string,
    order: string,
  ): Promise<SimilarWork[] | null> {
    const list = await similarFixes(person, order);
    if ("error" in list) return null;
    const work = await Promise.all(
      list.fixes.map(async ({ worked_ms, ...fix }) => {
        const cost = await labour.cost(person, fix.id);
        if ("error" in cost) return [];
        const time = cost.excludes_labour
          ? null
          : await labour.workOrder(person, fix.id);
        if (time && "error" in time) return [];
        return [
          {
            ...fix,
            worked_ms: worked_ms > 0 ? worked_ms : null,
            cost: costOf(
              cost,
              time,
              await unpricedStockIn(cost),
              fix.parts.length > 0,
            ),
            source: { kind: "work_order" as const, id: fix.id, code: fix.code },
          },
        ];
      }),
    );
    return work.flat();
  }

  return {
    async read(
      person: string,
      approval: string,
    ): Promise<ApprovalEvidenceAnswer | ApprovalEvidenceError> {
      const {
        rows: [actor],
      } = await pool.query<{ agent: boolean }>(
        "SELECT hum_is_agent($1) AS agent",
        [person],
      );
      if (actor?.agent) return { error: "approval_needs_person" };
      if (!UUID.test(approval)) return { error: "not_found" };
      const {
        rows: [row],
      } = await pool.query<Row>(
        `SELECT a.state, a.created_at AS asked_at, a.rule_id, a.rule_name,
                a.approver_person_id, a.approver_role, a.backup_person_id, a.forbid_own_request,
                (w.created_by = ($1::uuid)::text OR EXISTS (
                  SELECT 1 FROM request r WHERE r.work_order_id = w.id
                    AND r.state = 'approved' AND r.created_by = ($1::uuid)::text)) AS own_request,
                w.site_id, s.currency, w.id AS work_order_id, w.code, w.title,
                w.description, w.work_type, w.urgency, w.finish_by,
                w.estimated_cost::float8 AS estimated_cost,
                w.asset_id, asset.code AS asset_code, asset.name AS asset_name,
                w.location_id, l.code AS location_code, l.name AS location_name,
                l.name_message_key AS location_message_key,
                raiser.id AS raised_by_id, raiser.name AS raised_by_name,
                (SELECT r.id FROM request r
                 WHERE r.work_order_id = w.id AND r.state = 'approved' AND r.deleted_at IS NULL
                 ORDER BY r.created_at, r.id LIMIT 1) AS request_id,
                w.pm_id, pm.code AS pm_code
         FROM work_order_approval a
         JOIN work_order w ON w.id = a.work_order_id AND w.deleted_at IS NULL
         JOIN site s ON s.id = w.site_id
         JOIN location l ON l.id = w.location_id
         LEFT JOIN asset ON asset.id = w.asset_id
         LEFT JOIN pm ON pm.id = w.pm_id
         LEFT JOIN person raiser ON raiser.id::text = w.created_by
         WHERE a.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [person, approval],
      );
      if (!row) return { error: "not_found" };
      const reader = await readerOf(person, row);
      if (typeof reader === "object") return reader;
      if (row.state === "ended") return { error: "approval_ended" };
      const similar = await similarTo(person, row.work_order_id);
      if (!similar) return { error: "not_found" };
      const sources: EvidenceSource[] = [
        { kind: "approval", id: approval, code: null },
      ];
      if (row.request_id)
        sources.push({ kind: "request", id: row.request_id, code: null });
      if (row.pm_id)
        sources.push({ kind: "pm", id: row.pm_id, code: row.pm_code });
      return {
        evidence: {
          approval_id: approval,
          state: row.state,
          reader,
          what: {
            title: row.title,
            work_type: row.work_type,
            urgency: row.urgency,
            finish_by: row.finish_by?.toISOString() ?? null,
            asset:
              row.asset_id === null
                ? null
                : {
                    id: row.asset_id,
                    code: row.asset_code,
                    name: row.asset_name ?? "",
                  },
            location: {
              id: row.location_id,
              code: row.location_code,
              name: recordText(row.location_message_key, row.location_name),
            },
            estimated_cost: row.estimated_cost,
            currency: row.currency,
            source: {
              kind: "work_order",
              id: row.work_order_id,
              code: row.code,
            },
          },
          why: {
            description: row.description,
            rule: { id: row.rule_id, name: row.rule_name },
            asked_at: row.asked_at.toISOString(),
            raised_by:
              row.raised_by_id === null
                ? null
                : { id: row.raised_by_id, name: row.raised_by_name ?? "" },
            sources,
          },
          similar,
        },
        brief: null,
      };
    },
  };
}
