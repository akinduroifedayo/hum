import type { ApprovalRulesError, ApprovalRulesView } from "@hum/session";
import type { Context } from "hono";
import type { ApprovalRulesService } from "./approval-rules.ts";
import type { RouteGate } from "./route-gate.ts";

const STATUS = {
  not_found: 404,
  role_refused: 403,
  bad_request: 400,
  invalid: 400,
  id_taken: 409,
  approval_rule_changed: 409,
  approval_order_changed: 409,
} as const satisfies Record<ApprovalRulesError["error"], number>;

function answer(c: Context, result: ApprovalRulesView | ApprovalRulesError) {
  c.header("Cache-Control", "no-store");
  return "error" in result
    ? c.json(result, STATUS[result.error])
    : c.json(result);
}

const sent = (c: Context): Promise<unknown> => c.req.json().catch(() => null);

export function mountApprovalRuleRoutes(
  gate: RouteGate,
  rules: ApprovalRulesService,
) {
  gate.get("/api/sites/:siteId/approval-rules", async (c, auth) =>
    answer(c, await rules.read(auth.siteId, auth.heldRoles)),
  );
  gate.patch("/api/sites/:siteId/approval-rules", async (c, auth) =>
    answer(c, await rules.setOn(auth.actor, auth.siteId, await sent(c))),
  );
  gate.post("/api/sites/:siteId/approval-rules", async (c, auth) =>
    answer(c, await rules.add(auth.actor, auth.siteId, await sent(c))),
  );
  gate.put("/api/sites/:siteId/approval-rules/order", async (c, auth) =>
    answer(c, await rules.reorder(auth.actor, auth.siteId, await sent(c))),
  );
  const id = (c: Context) => (c.req.param("ruleId") ?? "").toLowerCase();
  gate.put("/api/sites/:siteId/approval-rules/:ruleId", async (c, auth) =>
    answer(c, await rules.save(auth.actor, auth.siteId, id(c), await sent(c))),
  );
  gate.patch("/api/sites/:siteId/approval-rules/:ruleId", async (c, auth) =>
    answer(
      c,
      await rules.setEnabled(auth.actor, auth.siteId, id(c), await sent(c)),
    ),
  );
  gate.delete("/api/sites/:siteId/approval-rules/:ruleId", async (c, auth) =>
    answer(c, await rules.remove(auth.actor, auth.siteId, id(c))),
  );
}
