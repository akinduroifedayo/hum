import type {
  AutomationRuleRuns,
  AutomationRulesError,
  AutomationRulesView,
  RuleDraftDecided,
  RuleDraftError,
  RuleDraftReply,
  RulePreviewView,
} from "@hum/session";
import type { Context } from "hono";
import type { createRuleDrafts } from "./automation-draft.ts";
import type { createAutomationRulesService } from "./automation-rules.ts";
import { ownPage } from "./key-pages.ts";
import type { RouteGate } from "./route-gate.ts";

export type AutomationRulesService = ReturnType<
  typeof createAutomationRulesService
>;
export type RuleDrafts = ReturnType<typeof createRuleDrafts>;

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
    | AutomationRulesView
    | AutomationRuleRuns
    | RulePreviewView
    | AutomationRulesError,
) {
  c.header("Cache-Control", "no-store");
  return "error" in result
    ? c.json(result, STATUS[result.error])
    : c.json(result);
}

const DRAFT_STATUS = {
  ...STATUS,
  draft_not_found: 409,
  draft_expired: 409,
  draft_decided: 409,
  draft_unsettled: 409,
} as const satisfies Record<RuleDraftError["error"], number>;

function draftAnswer(
  c: Context,
  result: RuleDraftReply | RuleDraftDecided | RuleDraftError,
) {
  c.header("Cache-Control", "no-store");
  return "error" in result
    ? c.json(result, DRAFT_STATUS[result.error])
    : c.json(result);
}

const sent = (c: Context): Promise<unknown> => c.req.json().catch(() => null);
const id = (c: Context) => (c.req.param("ruleId") ?? "").toLowerCase();

export function mountAutomationRuleRoutes(
  gate: RouteGate,
  rules: AutomationRulesService,
  /** Without it, nobody can describe a rule and those routes don't exist. */
  drafts?: RuleDrafts,
) {
  gate.get("/api/sites/:siteId/automation-rules", async (c, auth) => {
    const view = await rules.list(auth.actor, auth.siteId);
    return answer(
      c,
      "choices" in view && (await drafts?.ready(auth.siteId))
        ? { ...view, can_describe: true }
        : view,
    );
  });
  if (drafts) {
    gate.post("/api/sites/:siteId/automation-rules/draft", async (c, auth) => {
      const body = (await sent(c)) as { request?: unknown } | null;
      return draftAnswer(
        c,
        await drafts.draft(
          auth.actor,
          auth.siteId,
          body?.request,
          c.req.raw.signal,
        ),
      );
    });
    gate.post(
      "/api/sites/:siteId/automation-rules/draft/decision",
      async (c, auth) =>
        draftAnswer(
          c,
          await drafts.decide(auth.actor, auth.siteId, await sent(c)),
        ),
    );
  }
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
  gate.delete("/api/sites/:siteId/automation-rules/:ruleId", async (c, auth) =>
    answer(
      c,
      await rules.remove(auth.actor, auth.siteId, id(c), {
        version: Number(c.req.query("version") || Number.NaN),
      }),
    ),
  );
  gate.get(
    "/api/sites/:siteId/automation-rules/:ruleId/runs",
    async (c, auth) => {
      const { query, limit } = ownPage(c, "before");
      return answer(
        c,
        await rules.runs(
          auth.actor,
          auth.siteId,
          id(c),
          query.before ?? null,
          limit,
        ),
      );
    },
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
