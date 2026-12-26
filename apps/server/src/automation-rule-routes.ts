import type {
  AutomationRulesError,
  AutomationRulesView,
  RulePreviewView,
  SavedAutomationRule,
} from "@hum/session";
import type { Context } from "hono";
import type { createAutomationRulesService } from "./automation-rules.ts";
import type { RouteGate } from "./route-gate.ts";

export type AutomationRulesService = ReturnType<
  typeof createAutomationRulesService
>;

const STATUS = {
  not_found: 404,
  role_refused: 403,
  admin_only: 403,
  bad_request: 400,
  invalid: 400,
  preview_needed: 409,
  automation_order_changed: 409,
  automation_rule_changed: 409,
} as const satisfies Record<AutomationRulesError["error"], number>;

function answer(
  c: Context,
  result:
    | AutomationRulesView<SavedAutomationRule>
    | RulePreviewView
    | AutomationRulesError,
) {
  c.header("Cache-Control", "no-store");
  return "error" in result
    ? c.json(result, STATUS[result.error])
    : c.json(result);
}

const sent = (c: Context): Promise<unknown> => c.req.json().catch(() => null);
const id = (c: Context) => (c.req.param("ruleId") ?? "").toLowerCase();

export function mountAutomationRuleRoutes(
  gate: RouteGate,
  rules: AutomationRulesService,
) {
  gate.get("/api/sites/:siteId/automation-rules", async (c, auth) =>
    answer(c, await rules.list(auth.actor, auth.siteId)),
  );
  gate.post("/api/sites/:siteId/automation-rules", async (c, auth) =>
    answer(c, await rules.add(auth.actor, auth.siteId, await sent(c))),
  );
  gate.post("/api/sites/:siteId/automation-rules/preview", async (c, auth) =>
    answer(c, await rules.preview(auth.actor, auth.siteId, await sent(c))),
  );
  gate.put("/api/sites/:siteId/automation-rules/order", async (c, auth) =>
    answer(c, await rules.reorder(auth.actor, auth.siteId, await sent(c))),
  );
  gate.put("/api/sites/:siteId/automation-rules/:ruleId", async (c, auth) =>
    answer(c, await rules.edit(auth.actor, auth.siteId, id(c), await sent(c))),
  );
  gate.post(
    "/api/sites/:siteId/automation-rules/:ruleId/pause",
    async (c, auth) =>
      answer(
        c,
        await rules.pause(auth.actor, auth.siteId, id(c), await sent(c)),
      ),
  );
  gate.post(
    "/api/sites/:siteId/automation-rules/:ruleId/switch-on",
    async (c, auth) =>
      answer(
        c,
        await rules.switchOn(auth.actor, auth.siteId, id(c), await sent(c)),
      ),
  );
}
