import { parseDraftHandover, parseSaveReportHandover } from "@hum/session";
import type { Context } from "hono";
import type {
  ReportHandoverRefusal,
  ReportHandoversService,
} from "./report-handover.ts";
import { badRequest, idAt, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS = {
  not_found: 404,
  changed: 409,
  run_not_ready: 409,
  unsupported_figure: 409,
} as const satisfies Record<ReportHandoverRefusal["error"], number>;

const isRefusal = (result: object): result is ReportHandoverRefusal =>
  "error" in result;

function answer(c: Context, result: object): Response {
  c.header("Cache-Control", "no-store");
  return isRefusal(result)
    ? c.json({ error: result.error }, STATUS[result.error])
    : c.json(result);
}

const notFound = (c: Context) => answer(c, { error: "not_found" });

export function mountReportHandoverRoutes(
  gate: RouteGate,
  handovers: ReportHandoversService,
) {
  gate.get(
    "/api/sites/:siteId/report-handovers",
    async (c, { actor, siteId }) =>
      answer(c, await handovers.list(actor, siteId)),
  );

  gate.get(
    "/api/sites/:siteId/report-handovers/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const run = c.req.query("run");
      if (run !== undefined && !UUID.test(run)) return badRequest(c, "run");
      return answer(
        c,
        await handovers.open(actor, siteId, id, run?.toLowerCase() ?? null),
      );
    },
  );

  gate.put(
    "/api/sites/:siteId/report-handovers/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseSaveReportHandover, async (input) =>
        answer(c, await handovers.save(actor, siteId, id, input)),
      );
    },
  );

  gate.delete(
    "/api/sites/:siteId/report-handovers/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const result = await handovers.discard(actor, siteId, id);
      return isRefusal(result) ? answer(c, result) : c.body(null, 204);
    },
  );

  gate.post(
    "/api/sites/:siteId/report-handovers/:id/summary",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseDraftHandover, async ({ run }) =>
        answer(c, await handovers.draft(actor, siteId, id, run)),
      );
    },
  );
}
