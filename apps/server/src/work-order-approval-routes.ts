import type {
  ApprovalDecisionError,
  ApprovalEvidence,
  ApprovalItem,
  ApprovalReassignError,
  ApprovalSubmitError,
} from "@hum/session";
import type { Context } from "hono";
import type { Pool } from "pg";
import { rolesAt, siteVisibleTo } from "./access.ts";
import type { ApprovalBriefs } from "./approval-brief.ts";
import type { ApprovalEvidenceReader } from "./approval-evidence.ts";
import type { RouteGate, Target } from "./route-gate.ts";
import type { WorkOrderApprovalDecisionsService } from "./work-order-approval-decisions.ts";
import {
  approvalItem,
  approvalQueue,
  approvalSite,
} from "./work-order-approval-queue.ts";
import { toldOf } from "./work-order-approval-reads.ts";
import type { WorkOrdersService } from "./work-orders.ts";

type Refusal =
  | ApprovalDecisionError
  | ApprovalReassignError
  | ApprovalSubmitError;

const STATUS = {
  bad_request: 400,
  invalid: 400,
  role_refused: 403,
  approval_needs_person: 403,
  approval_not_asked: 403,
  approval_own_request: 403,
  not_found: 404,
  approval_work_changed: 409,
  approval_ended: 409,
  approval_decided: 409,
  approval_reassigned: 409,
  approval_not_rejected: 409,
  approval_nothing_changed: 409,
  work_order_started: 409,
} as const satisfies Record<Refusal["error"], number>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function answer(c: Context, result: Refusal | object) {
  c.header("Cache-Control", "no-store");
  return "error" in result
    ? c.json(result, STATUS[(result as Refusal).error])
    : c.json(result);
}

const sent = (c: Context): Promise<unknown> => c.req.json().catch(() => null);
const id = (c: Context) => (c.req.param("id") ?? "").toLowerCase();

/** The approvals people decide (#1488). Only a person: an agent's key is refused on every one. */
export function mountWorkOrderApprovalRoutes(
  routes: RouteGate,
  {
    pool,
    decisions,
    workOrders,
    evidence,
    briefs,
  }: {
    pool: Pool;
    decisions: WorkOrderApprovalDecisionsService;
    workOrders: Pick<WorkOrdersService, "detail">;
    /** Without it, the evidence route doesn't exist (#1492). */
    evidence?: ApprovalEvidenceReader | undefined;
    /** Without it, the brief route doesn't exist (#1492). */
    briefs?: ApprovalBriefs | undefined;
  },
) {
  const gate = routes.forbidAgents();
  const at = async (
    actor: string,
    site: string | null | undefined,
  ): Promise<Target | null> =>
    site ? { siteId: site, heldRoles: await rolesAt(pool, actor, site) } : null;
  const ofApproval = {
    resolveTarget: async (c: Context, actor: string) =>
      UUID.test(id(c))
        ? at(actor, await approvalSite(pool, actor, id(c)))
        : null,
  };
  const ofWorkOrder = {
    resolveTarget: async (c: Context, actor: string) => {
      if (!UUID.test(id(c))) return null;
      const { rows } = await pool.query<{ site_id: string }>(
        `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
         WHERE w.id = $2 AND w.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
        [actor, id(c)],
      );
      return at(actor, rows[0]?.site_id);
    },
  };

  /** Sends an answer about this approval, once Hum has kept that they were told of its rejection. */
  async function answerOn(
    c: Context,
    actor: string,
    item: ApprovalItem,
    result: Refusal | object,
  ) {
    if (item.state === "rejected")
      await toldOf(pool, actor, [item.work_order.id]);
    return answer(c, result);
  }

  gate.get("/api/sites/:siteId/work-order-approvals", async (c, auth) => {
    const scope = c.req.query("for") ?? "me";
    return scope === "me" || scope === "everyone"
      ? answer(
          c,
          await approvalQueue(
            pool,
            auth.siteId,
            { id: auth.actor, held: auth.heldRoles },
            scope,
          ),
        )
      : answer(c, { error: "bad_request" });
  });
  gate.get(
    "/api/work-order-approvals/:id",
    async (c, auth) => {
      const item = await approvalItem(pool, id(c), {
        id: auth.actor,
        held: auth.heldRoles,
      });
      return "error" in item
        ? answer(c, item)
        : answerOn(c, auth.actor, item, item);
    },
    ofApproval,
  );
  if (evidence)
    gate.get(
      "/api/work-order-approvals/:id/evidence",
      async (c, { actor }) => {
        const looked = await evidence.look(actor, id(c));
        if ("error" in looked) return answer(c, looked);
        const { item } = looked;
        if ("moved" in looked) return answerOn(c, actor, item, looked.moved);
        const found: ApprovalEvidence = {
          approval_id: item.approval_id,
          facts_version: item.facts_version,
          similar: looked.seen.similar,
          ai_on: looked.seen.ai_on,
        };
        return answerOn(c, actor, item, found);
      },
      ofApproval,
    );
  if (briefs)
    gate.post(
      "/api/work-order-approvals/:id/brief",
      async (c, { actor }) => {
        const written = await briefs.write(actor, id(c), await sent(c));
        return "error" in written
          ? answer(c, written)
          : answerOn(c, actor, written.item, written.answer);
      },
      ofApproval,
    );
  gate.post(
    "/api/work-order-approvals/:id/decision",
    async (c, auth) =>
      answer(c, await decisions.decide(auth.actor, id(c), await sent(c))),
    ofApproval,
  );
  gate.post(
    "/api/work-order-approvals/:id/reassign",
    async (c, auth) =>
      answer(c, await decisions.reassign(auth.actor, id(c), await sent(c))),
    ofApproval,
  );
  gate.post(
    "/api/work-orders/:id/submit-approval",
    async (c, auth) => {
      const submitted = await decisions.submitAgain(
        auth.actor,
        id(c),
        await sent(c),
      );
      if ("error" in submitted) return answer(c, submitted);
      const detail = await workOrders.detail(auth.actor, id(c));
      // Their access can end once the submission is saved.
      return "error" in detail
        ? answer(c, { error: "not_found" })
        : answer(c, { ...submitted, detail });
    },
    ofWorkOrder,
  );
}
