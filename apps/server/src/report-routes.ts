import {
  parsePublishReport,
  parseReportScheduleSettings,
  parseRestoreReport,
  parseSaveReport,
  parseSaveReportAudience,
  parseSaveReportDraft,
  parseSaveReportGrant,
  parseSaveReportSchedule,
  parseSaveReportTemplate,
  parseSaveReportView,
  parseStartReportRun,
  parseTrashReport,
  REPORT_PAGE_ROWS,
  type ReportEvidenceAsk,
  ReportProblem,
  type ReportRefusal,
} from "@hum/session";
import type { Context } from "hono";
import type { ReportBuilderService } from "./report-builder.ts";
import type { ReportRunsService } from "./report-runs.ts";
import type { ReportSchedulesService } from "./report-schedules.ts";
import type { ReportSharingService } from "./report-sharing.ts";
import type { ReportTrashService } from "./report-trash.ts";
import type { ReportVersionsService } from "./report-versions.ts";
import type { RouteGate } from "./route-gate.ts";
import { evidenceFor, openedRunFor, runFor } from "./stop-shapes.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS = {
  not_found: 404,
  changed: 409,
  name_taken: 409,
  record_not_here: 409,
  view_outdated: 409,
  run_active: 409,
  run_not_ready: 409,
  export_active: 409,
  export_not_ready: 409,
  nothing_to_capture: 409,
  access_refused: 403,
  publish_draft: 409,
  chart_unresolved: 409,
  person_not_here: 409,
  person_blocked: 409,
  owner_active: 409,
  audience_not_here: 409,
  replacement_refused: 409,
  schedule_paused: 409,
  not_retryable: 409,
} as const satisfies Record<ReportRefusal["error"], number>;

export const isRefusal = (result: object): result is ReportRefusal =>
  "error" in result;

export function answer(
  c: Context,
  result: object,
  status: 200 | 202 = 200,
): Response {
  c.header("Cache-Control", "no-store");
  return isRefusal(result)
    ? c.json({ error: result.error }, STATUS[result.error])
    : c.json(result, status);
}

export const notFound = (c: Context) => answer(c, { error: "not_found" });

export const idAt = (
  c: Context,
  name:
    | "id"
    | "viewId"
    | "personId"
    | "reportId"
    | "exportId"
    | "scheduleId"
    | "deliveryId",
): string | null => {
  const id = c.req.param(name) ?? "";
  return UUID.test(id) ? id.toLowerCase() : null;
};

export const badRequest = (c: Context, field: string) =>
  c.json({ error: "bad_request", field }, 400);

export const limitAt = (c: Context): number | null => {
  const limit = c.req.query("limit") ?? String(REPORT_PAGE_ROWS);
  return /^[1-9]\d{0,2}$/.test(limit) && Number(limit) <= REPORT_PAGE_ROWS
    ? Number(limit)
    : null;
};

const revisionFrom = (text: string | undefined): number | null =>
  text !== undefined && /^[1-9][0-9]{0,8}$/.test(text) ? Number(text) : null;

/** Reads which of a chart's records a caller asks for, or says what is wrong. */
export async function withEvidenceAsk(
  c: Context,
  use: (chart: string, ask: ReportEvidenceAsk) => Promise<Response>,
): Promise<Response> {
  const chart = c.req.query("chart") ?? "";
  if (!UUID.test(chart)) return badRequest(c, "chart");
  const from = c.req.query("from") ?? "0";
  if (!/^\d{1,9}$/.test(from)) return badRequest(c, "from");
  const limit = limitAt(c);
  if (limit === null) return badRequest(c, "limit");
  const period = c.req.query("period");
  if (period !== undefined && period !== "previous")
    return badRequest(c, "period");
  // An empty `group` asks for the records with nothing in the grouping.
  const key = c.req.query("group");
  return use(chart.toLowerCase(), {
    period,
    group: key === undefined ? undefined : { key: key || null },
    from: Number(from),
    limit,
  });
}

/** Hands on a body that parses; anything else is a 400 naming the field. */
export async function withBody<T>(
  c: Context,
  parse: (body: unknown) => T,
  use: (input: T) => Promise<Response>,
): Promise<Response> {
  const body: unknown = await c.req.json().catch(() => null);
  return withParsed(c, () => parse(body), use);
}

export async function withParsed<T>(
  c: Context,
  parse: () => T,
  use: (input: T) => Promise<Response>,
): Promise<Response> {
  let input: T;
  try {
    input = parse();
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
      const revision = revisionFrom(c.req.query("revision"));
      if (revision === null) return badRequest(c, "revision");
      const result = await reports.discardDraft(actor, siteId, id, revision);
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

export function mountReportScheduleRoutes(
  gate: RouteGate,
  schedules: ReportSchedulesService,
) {
  gate.get(
    "/api/sites/:siteId/reports/:id/schedules",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await schedules.list(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.post(
    "/api/sites/:siteId/reports/:id/schedules/preview",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseReportScheduleSettings, async (input) =>
        answer(c, await schedules.preview(actor, siteId, id, input)),
      );
    },
  );

  gate.put(
    "/api/sites/:siteId/reports/:id/schedules/:scheduleId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const schedule = idAt(c, "scheduleId");
      if (!id || !schedule) return notFound(c);
      return withBody(c, parseSaveReportSchedule, async (input) =>
        answer(c, await schedules.save(actor, siteId, id, schedule, input)),
      );
    },
  );

  gate.post(
    "/api/sites/:siteId/reports/:id/schedules/:scheduleId/pause",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const schedule = idAt(c, "scheduleId");
      return id && schedule
        ? answer(c, await schedules.pause(actor, siteId, id, schedule))
        : notFound(c);
    },
  );

  gate.post(
    "/api/sites/:siteId/reports/:id/schedules/:scheduleId/resume",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const schedule = idAt(c, "scheduleId");
      return id && schedule
        ? answer(c, await schedules.resume(actor, siteId, id, schedule))
        : notFound(c);
    },
  );

  gate.get(
    "/api/sites/:siteId/reports/:id/schedules/:scheduleId/deliveries",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const schedule = idAt(c, "scheduleId");
      return id && schedule
        ? answer(c, await schedules.deliveries(actor, siteId, id, schedule))
        : notFound(c);
    },
  );

  gate.post(
    "/api/sites/:siteId/reports/:id/schedules/:scheduleId/deliveries/:deliveryId/retry",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const schedule = idAt(c, "scheduleId");
      const delivery = idAt(c, "deliveryId");
      return id && schedule && delivery
        ? answer(
            c,
            await schedules.retry(actor, siteId, id, schedule, delivery),
          )
        : notFound(c);
    },
  );
}

export function mountReportSharingRoutes(
  gate: RouteGate,
  sharing: ReportSharingService,
) {
  gate.get(
    "/api/sites/:siteId/reports/:id/sharing",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await sharing.read(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.put(
    "/api/sites/:siteId/reports/:id/audiences",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseSaveReportAudience, async (input) =>
        answer(c, await sharing.setAudience(actor, siteId, id, input)),
      );
    },
  );

  gate.put(
    "/api/sites/:siteId/reports/:id/blocks/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      return id && person
        ? answer(c, await sharing.block(actor, siteId, id, person))
        : notFound(c);
    },
  );

  gate.delete(
    "/api/sites/:siteId/reports/:id/blocks/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      return id && person
        ? answer(c, await sharing.unblock(actor, siteId, id, person))
        : notFound(c);
    },
  );
}

export function mountReportVersionRoutes(
  gate: RouteGate,
  versions: ReportVersionsService,
) {
  gate.get(
    "/api/sites/:siteId/reports/:id/versions",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const asked = c.req.query("before");
      const before = revisionFrom(asked);
      if (asked !== undefined && before === null)
        return badRequest(c, "revision");
      return answer(c, await versions.list(actor, siteId, id, before));
    },
  );

  gate.get(
    "/api/sites/:siteId/reports/:id/versions/:revision",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const revision = revisionFrom(c.req.param("revision"));
      return id && revision
        ? answer(c, await versions.open(actor, siteId, id, revision))
        : notFound(c);
    },
  );

  gate.post(
    "/api/sites/:siteId/reports/:id/versions/:revision/restore",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const revision = revisionFrom(c.req.param("revision"));
      if (!id || !revision) return notFound(c);
      return withBody(c, parseRestoreReport, async (input) =>
        answer(c, await versions.restore(actor, siteId, id, revision, input)),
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
  gate.get(
    "/api/sites/:siteId/reports/:id/numbers",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await runs.numbers(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.post("/api/sites/:siteId/report-runs", (c, { actor, siteId }) =>
    withBody(c, parseStartReportRun, async ({ id, source }) =>
      answer(c, runFor(c, await runs.start(actor, siteId, id, source)), 202),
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
        : answer(c, runFor(c, await runs.read(actor, siteId, id, limit)));
    },
  );

  gate.get(
    "/api/sites/:siteId/report-runs/:id/opened",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, openedRunFor(c, await runs.opened(actor, siteId, id)))
        : notFound(c);
    },
  );

  gate.get(
    "/api/sites/:siteId/report-runs/:id/evidence",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withEvidenceAsk(c, async (chart, ask) =>
        answer(
          c,
          evidenceFor(c, await runs.evidence(actor, siteId, id, chart, ask)),
        ),
      );
    },
  );

  gate.post(
    "/api/sites/:siteId/report-runs/:id/cancel",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, runFor(c, await runs.cancel(actor, siteId, id)))
        : notFound(c);
    },
  );
}
