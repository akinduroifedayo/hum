import type {
  ApprovalFactChange,
  ApprovalItem,
  EvidenceCost,
  EvidenceSource,
  PartUsed,
  SimilarWork,
  WorkOrderCost,
  WorkOrderLabour,
} from "@hum/session";
import type { Pool } from "pg";
import { type HeldRoles, heldList, mayDo, rolesAt } from "./access.ts";
import type { AiGateway } from "./ai.ts";
import { type LabourService, readLabourSetting } from "./labour.ts";
import { reconcileCloseOutParts } from "./part-close-out.ts";
import { refusedOn } from "./route-gate.ts";
import { approvalItem, approvalSite } from "./work-order-approval-queue.ts";
import { changedFacts } from "./work-order-approval-reads.ts";
import type { WorkOrdersService } from "./work-orders.ts";

export const APPROVAL_BRIEF = "approval_brief";

export type ApprovalRefusal = { error: "not_found" | "role_refused" };
export interface ApprovalMoved {
  error: "approval_work_changed";
  changes: ApprovalFactChange[];
}

/** The approval as this person may open it now, with what it was read beside. */
export interface SeenApproval {
  item: ApprovalItem;
  site: string;
  time_zone: string;
  similar: SimilarWork[];
  /** The request and the PM the work came from, if this person can open them. */
  request: EvidenceSource | null;
  pm: EvidenceSource | null;
  ai_on: boolean;
}
export type Looked =
  | ApprovalRefusal
  /** `item` is the last one read, so the route can say who was told of it. */
  | { item: ApprovalItem; ai_on: boolean; moved: ApprovalMoved }
  | { item: ApprovalItem; seen: SeenApproval };

type Opened = {
  item: ApprovalItem;
  site: string;
  held: HeldRoles;
  /** Whether the site has opened labour cost to everyone who reads it. */
  labour_open: boolean;
};

/** The facts and what this person may see of them. What is read between two that differ isn't answered. */
const viewOf = ({ item, held, labour_open }: Opened) =>
  JSON.stringify([item.facts_version, heldList(held).sort(), labour_open]);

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
  parts: { unpriced: number; missing: boolean },
): EvidenceCost {
  const time = labour?.lines ?? [];
  const priced = {
    labour: time.some((line) => !unpricedTime(line)),
    parts: cost.parts.lines > parts.unpriced,
    services: cost.services.lines > 0,
    other: cost.other.lines > 0,
  };
  const unpriced: EvidenceCost["unpriced"] = [];
  if (time.some(unpricedTime)) unpriced.push("labour");
  if (parts.unpriced > 0 || parts.missing) unpriced.push("parts");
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
 * Reads what an approver goes by beside the approval itself (#1492, Approval
 * rule 10): what similar past work took and cost. `approvalItem` alone says who
 * may, and everything is read as that person may see it now.
 */
export function createApprovalEvidence({
  pool,
  gateway,
  similarFixes,
  labour,
}: {
  pool: Pool;
  gateway: Pick<AiGateway, "ready">;
  similarFixes: WorkOrdersService["similarFixes"];
  labour: Pick<LabourService, "cost" | "workOrder">;
}) {
  async function open(
    person: string,
    approval: string,
  ): Promise<Opened | ApprovalRefusal> {
    const site = await approvalSite(pool, person, approval);
    if (!site) return { error: "not_found" };
    const held = await rolesAt(pool, person, site);
    // i18n-ignore: a route key, not words
    const refused = refusedOn("GET /api/work-order-approvals/:id", held);
    if (refused) return { error: refused };
    const { labour_cost_open } = await readLabourSetting(pool, site);
    const item = await approvalItem(pool, approval, { id: person, held });
    return "error" in item
      ? item
      : { item, site, held, labour_open: labour_cost_open };
  }

  /**
   * How many of the parts this cost counts were recorded with no cost, unlike
   * a cost of 0, and whether the close-out names a part that none of them
   * covers. Close-outs keep no part id, so parts match as the work order's own
   * parts list matches them, and one that went back in full covers nothing.
   */
  async function partsIn(
    order: string,
    { part_lines = [], purchase_lines = [] }: WorkOrderCost,
  ) {
    const { rows } = await pool.query<{
      part_id: string;
      name: string;
      code: string;
      asset_id: string | null;
      issued: number;
      returned: number;
      unpriced: number;
    }>(
      `SELECT line.part_id, p.name, p.code, line.asset_id,
              coalesce(sum(line.quantity) FILTER (WHERE NOT line.back), 0)::float8 AS issued,
              coalesce(sum(line.quantity) FILTER (WHERE line.back), 0)::float8 AS returned,
              (count(*) FILTER (WHERE line.no_cost))::int AS unpriced
       FROM (
         SELECT part_id, CASE WHEN checkpoint_id IS NOT NULL THEN asset_id END AS asset_id,
                quantity, issue_id IS NOT NULL AS back, no_cost
         FROM part_movement WHERE id = ANY ($1::uuid[])
         UNION ALL
         SELECT q.part_id, NULL, r.accepted_units, false, false
         FROM purchase_receipt r
         JOIN purchase_request q ON q.site_id = r.site_id AND q.id = r.request_id
         WHERE r.id = ANY ($2::uuid[])) line
       JOIN part p ON p.id = line.part_id
       GROUP BY line.part_id, p.name, p.code, line.asset_id`,
      [
        part_lines.map((line) => line.id),
        purchase_lines
          .filter((line) => line.kind === "parts")
          .map((line) => line.id),
      ],
    );
    const typed = await pool.query<{ parts_used: PartUsed[] | null }>(
      "SELECT parts_used FROM work_order_closeout WHERE id = $1 AND deleted_at IS NULL",
      [order],
    );
    const { typed_unmatched } = reconcileCloseOutParts(
      rows.filter((part) => part.issued > part.returned),
      typed.rows[0]?.parts_used ?? [],
    );
    return {
      unpriced: rows.reduce((sum, part) => sum + part.unpriced, 0),
      missing: typed_unmatched.length > 0,
    };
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
            cost: costOf(cost, time, await partsIn(fix.id, cost)),
            source: { kind: "work_order" as const, id: fix.id, code: fix.code },
          },
        ];
      }),
    );
    return work.flat();
  }

  async function sourcesOf({ item, site, held }: Opened) {
    if (!mayDo(held, "readSiteRecords")) return { request: null, pm: null };
    const { asked_by, work_order } = item;
    const requests = await pool.query<{ id: string }>(
      `SELECT id FROM request
       WHERE work_order_id = $1 AND site_id = $2 AND state = 'approved' AND deleted_at IS NULL
       ORDER BY created_at, id LIMIT 1`,
      [work_order.id, site],
    );
    const pms = await pool.query<{ id: string; code: string }>(
      "SELECT id, code FROM pm WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL",
      [asked_by.kind === "pm" ? asked_by.id : null, site],
    );
    const [request] = requests.rows;
    const [pm] = pms.rows;
    return {
      request: request
        ? { kind: "request" as const, id: request.id, code: null }
        : null,
      pm: pm ? { kind: "pm" as const, ...pm } : null,
    };
  }

  async function changesSince(
    { item, site }: Pick<Opened, "item" | "site">,
    facts_version: string,
  ): Promise<ApprovalMoved | null> {
    const changes = await changedFacts(
      pool,
      site,
      item.work_order.id,
      facts_version,
    );
    return changes && { error: "approval_work_changed", changes };
  }

  return {
    open,
    changesSince,

    /**
     * The approval, then similar work, then the approval again, so what is
     * answered belongs to the facts and the access it is answered with. If
     * either moved in between, it reads once more, and says so if it still moves.
     */
    async look(person: string, approval: string): Promise<Looked> {
      const first = await open(person, approval);
      if ("error" in first) return first;
      let before = first;
      for (let tries = 0; tries < 2; tries += 1) {
        const similar = await similarTo(person, before.item.work_order.id);
        const sources = await sourcesOf(before);
        const { rows } = await pool.query<{ time_zone: string }>(
          "SELECT time_zone FROM site WHERE id = $1",
          [before.site],
        );
        const ai_on = await gateway.ready(before.site, APPROVAL_BRIEF);
        const after = await open(person, approval);
        if ("error" in after) return after;
        const [at] = rows;
        if (similar && at && viewOf(after) === viewOf(before))
          return {
            item: after.item,
            seen: {
              item: after.item,
              site: after.site,
              ...at,
              similar,
              ...sources,
              ai_on,
            },
          };
        before = after;
      }
      const moved = await changesSince(before, first.item.facts_version);
      return {
        item: before.item,
        ai_on: await gateway.ready(before.site, APPROVAL_BRIEF),
        moved: moved ?? { error: "approval_work_changed", changes: [] },
      };
    },
  };
}
export type ApprovalEvidenceReader = ReturnType<typeof createApprovalEvidence>;
