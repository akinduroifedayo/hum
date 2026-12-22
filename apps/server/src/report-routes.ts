import {
  parsePublishReport,
  parseSaveReport,
  parseSaveReportDraft,
  parseSaveReportGrant,
  parseSaveReportTemplate,
  parseSaveReportView,
  parseStartReportRun,
  parseTrashReport,
  REPORT_PAGE_ROWS,
  ReportProblem,
  type ReportRefusal,
} from "@hum/session";
import type { Context } from "hono";
import type { ReportBuilderService } from "./report-builder.ts";
import type { ReportRunsService } from "./report-runs.ts";
import type { ReportTrashService } from "./report-trash.ts";
import type { RouteGate } from "./route-gate.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS = {
  not_found: 404,
  changed: 409,
  name_taken: 409,
  record_not_here: 409,
  view_outdated: 409,
  run_active: 409,
  access_refused: 403,
  publish_draft: 409,
  person_not_here: 409,
  replacement_refused: 409,
} as const satisfies Record<ReportRefusal["error"], number>;

const isRefusal = (result: object): result is ReportRefusal =>
  "error" in result;

function answer(c: Context, result: object, status: 200 | 202 = 200): Response {
  c.header("Cache-Control", "no-store");
  return isRefusal(result)
    ? c.json({ error: result.error }, STATUS[result.error])
    : c.json(result, status);
}

const notFound = (c: Context) => answer(c, { error: "not_found" });

const idAt = (
  c: Context,
  name: "id" | "viewId" | "personId",
): string | null => {
  const id = c.req.param(name) ?? "";
  return UUID.test(id) ? id.toLowerCase() : null;
};

const badRequest = (c: Context, field: string) =>
  c.json({ error: "bad_request", field }, 400);

const limitAt = (c: Context): number | null => {
  const limit = c.req.query("limit") ?? String(REPORT_PAGE_ROWS);
  return /^[1-9]\d{0,2}$/.test(limit) && Number(limit) <= REPORT_PAGE_ROWS
    ? Number(limit)
    : null;
};

async function withBody<T>(
  c: Context,
  parse: (body: unknown) => T,
  use: (input: T) => Promise<Response>,
): Promise<Response> {
  let input: T;
  try {
    input = parse(await c.req.json().catch(() => null));
  } catch (err) {
    if (!(err instanceof ReportProblem)) throw err;
    return badRequest(c, err.field);
  }
  return use(input);
}

export function mountReportBuilderRoutes(
  gate: RouteGate,
  reports: ReportBuilderService,
) {
  gate.get("/api/sites/:siteId/reports", async (c, { actor, siteId }) =>
    answer(c, await reports.list(actor, siteId)),
  );

  gate.get("/api/sites/:siteId/reports/:id", async (c, { actor, siteId }) => {
    const id = idAt(c, "id");
    return id ? answer(c, await reports.open(actor, siteId, id)) : notFound(c);
  });

  gate.put("/api/sites/:siteId/reports/:id", async (c, { actor, siteId }) => {
    const id = idAt(c, "id");
    if (!id) return notFound(c);
    return withBody(c, parseSaveReport, async (input) =>
      answer(c, await reports.save(actor, siteId, id, input)),
    );
  });

  gate.get(
    "/api/sites/:siteId/reports/:id/views",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await reports.views(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.put(
    "/api/sites/:siteId/reports/:id/views/:viewId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const view = idAt(c, "viewId");
      if (!id || !view) return notFound(c);
      return withBody(c, parseSaveReportView, async (input) =>
        answer(c, await reports.saveView(actor, siteId, id, view, input)),
      );
    },
  );

  gate.get(
    "/api/sites/:siteId/reports/:id/grants",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await reports.grants(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.put(
    "/api/sites/:siteId/reports/:id/grants/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      if (!id || !person) return notFound(c);
      return withBody(c, parseSaveReportGrant, async ({ access }) =>
        answer(c, await reports.grant(actor, siteId, id, person, access)),
      );
    },
  );

  gate.delete(
    "/api/sites/:siteId/reports/:id/grants/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      return id && person
        ? answer(c, await reports.revoke(actor, siteId, id, person))
        : notFound(c);
    },
  );

  gate.get("/api/sites/:siteId/report-drafts", async (c, { actor, siteId }) =>
    answer(c, await reports.drafts(actor, siteId)),
  );

  gate.put(
    "/api/sites/:siteId/report-drafts/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseSaveReportDraft, async (input) =>
        answer(c, await reports.saveDraft(actor, siteId, id, input)),
      );
    },
  );

  gate.delete(
    "/api/sites/:siteId/report-drafts/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const result = await reports.discardDraft(actor, siteId, id);
      return isRefusal(result) ? answer(c, result) : c.body(null, 204);
    },
  );

  gate.post(
    "/api/sites/:siteId/report-drafts/:id/publish",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parsePublishReport, async ({ revision }) =>
        answer(c, await reports.publish(actor, siteId, id, revision)),
      );
    },
  );

  gate.get(
    "/api/sites/:siteId/report-templates",
    async (c, { actor, siteId }) =>
      answer(c, await reports.templates(actor, siteId)),
  );

  gate.put(
    "/api/sites/:siteId/report-templates/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseSaveReportTemplate, async (input) =>
        answer(c, await reports.saveTemplate(actor, siteId, id, input)),
      );
    },
  );
}

export function mountReportTrashRoutes(
  gate: RouteGate,
  trash: ReportTrashService,
) {
  gate.get(
    "/api/sites/:siteId/reports/:id/dependents",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await trash.preview(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.post(
    "/api/sites/:siteId/reports/:id/trash",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseTrashReport, async (input) =>
        answer(c, await trash.trash(actor, siteId, id, input)),
      );
    },
  );

  gate.get("/api/sites/:siteId/report-trash", async (c, { actor, siteId }) =>
    answer(c, await trash.list(actor, siteId)),
  );

  gate.post(
    "/api/sites/:siteId/report-trash/:id/restore",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await trash.restore(actor, siteId, id))
        : notFound(c);
    },
  );
}

export function mountReportRunRoutes(gate: RouteGate, runs: ReportRunsService) {
  gate.post("/api/sites/:siteId/report-runs", (c, { actor, siteId }) =>
    withBody(c, parseStartReportRun, async ({ id, source }) =>
      answer(c, await runs.start(actor, siteId, id, source), 202),
    ),
  );

  gate.get(
    "/api/sites/:siteId/report-runs/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const limit = limitAt(c);
      return limit === null
        ? badRequest(c, "limit")
        : answer(c, await runs.read(actor, siteId, id, limit));
    },
  );

  gate.get(
    "/api/sites/:siteId/report-runs/:id/evidence",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const chart = c.req.query("chart") ?? "";
      if (!UUID.test(chart)) return badRequest(c, "chart");
      const from = c.req.query("from") ?? "0";
      if (!/^\d{1,9}$/.test(from)) return badRequest(c, "from");
      const limit = limitAt(c);
      if (limit === null) return badRequest(c, "limit");
      // An empty `group` asks for the records with nothing in the grouping.
      const key = c.req.query("group");
      return answer(
        c,
        await runs.evidence(actor, siteId, id, chart.toLowerCase(), {
          group: key === undefined ? undefined : { key: key || null },
          from: Number(from),
          limit,
        }),
      );
    },
  );

  gate.post(
    "/api/sites/:siteId/report-runs/:id/cancel",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id ? answer(c, await runs.cancel(actor, siteId, id)) : notFound(c);
    },
  );
}
