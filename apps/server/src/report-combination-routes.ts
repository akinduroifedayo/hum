import { parseReportCombination } from "@hum/session";
import type { Context } from "hono";
import type { ReportRelationshipsService } from "./report-relationships.ts";
import { answer, notFound, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

type Reply =
  | Awaited<ReturnType<ReportRelationshipsService["fields"]>>
  | Awaited<ReturnType<ReportRelationshipsService["answer"]>>;

function reply(c: Context, result: Reply): Response {
  if (!("error" in result)) return answer(c, result);
  if (result.error === "not_found") return notFound(c);
  c.header("Cache-Control", "no-store");
  return c.json(result, 400);
}

export function mountReportCombinationRoutes(
  gate: RouteGate,
  relationships: ReportRelationshipsService,
) {
  gate.get(
    "/api/sites/:siteId/report-combinations/fields",
    async (c, { actor, siteId }) =>
      reply(c, await relationships.fields(actor, siteId)),
  );

  // Reads only: the settings travel in the body because they don't fit a URL.
  gate.post(
    "/api/sites/:siteId/report-combinations",
    async (c, { actor, siteId }) =>
      withBody(c, parseReportCombination, async (asked) =>
        reply(c, await relationships.answer(actor, siteId, asked)),
      ),
  );
}
