import { t } from "@hum/i18n/server";
import type {
  OpenedReportRun,
  ReportEvidencePage,
  ReportResult,
  ReportRun,
  ReportSnapshot,
} from "@hum/session";
import { readsStopShape, STOP_SHAPES_HEADER } from "@hum/session";
import type { ReliabilityEvent } from "@hum/session/report-reliability";
import type { Context } from "hono";

/**
 * Every stop stays, with its times, cause and shift, so an older client's
 * totals and splits stay whole. That client needs a work order on each stop: it
 * shows `code` and opens `id`. So a stop with none it can open says so in
 * words. They fit both a stop with no work order and one whose work order this
 * person can't open, and give neither away. `none` can't be a work order's ID,
 * so an older phone doesn't open it, and an older web tab that does gets Hum's
 * usual `not_found`. An empty ID reads there as "Hum didn't answer".
 */
const olderEvent = (event: ReliabilityEvent): ReliabilityEvent => ({
  ...event,
  stops: event.stops.map(({ start_uncertain: _, ...stop }) => ({
    ...stop,
    work_order: stop.work_order ?? {
      id: "none",
      code: t("server.report.noWorkOrderToOpen"),
    },
  })),
});

function olderResult<R extends ReportResult>(result: R): R;
function olderResult(result: ReportResult): ReportResult {
  if (result.source !== "asset_stops") return result;
  const { reliability, period } = result;
  return {
    ...result,
    reliability: {
      ...reliability,
      events: reliability.events.map(olderEvent),
    },
    ...(period && {
      period: {
        ...period,
        previous: period.previous && olderResult(period.previous),
      },
    }),
  };
}

const older = (results: ReportResult[] | null) =>
  results === null ? null : results.map((result) => olderResult(result));

/** Only at the answer: what Hum keeps of a run or a snapshot is whole, for every client. */
const reads = (c: Context) =>
  readsStopShape(c.req.header(STOP_SHAPES_HEADER), "no_work_order");

type Refusal = { error: string };
const refused = (answer: object): answer is Refusal => "error" in answer;

const readRun = (c: Context, run: ReportRun): ReportRun =>
  reads(c) ? run : { ...run, results: older(run.results) };

export const runFor = <E extends Refusal>(
  c: Context,
  run: ReportRun | E,
): ReportRun | E => (refused(run) ? run : readRun(c, run));

export const openedRunFor = <E extends Refusal>(
  c: Context,
  opened: OpenedReportRun | E,
): OpenedReportRun | E =>
  refused(opened) ? opened : { ...opened, run: readRun(c, opened.run) };

export const snapshotFor = <E extends Refusal>(
  c: Context,
  snapshot: ReportSnapshot | E,
): ReportSnapshot | E =>
  reads(c) || refused(snapshot) || !snapshot.content
    ? snapshot
    : {
        ...snapshot,
        content: {
          ...snapshot.content,
          results: snapshot.content.results.map((each) => olderResult(each)),
        },
      };

export const evidenceFor = <E extends Refusal>(
  c: Context,
  page: ReportEvidencePage | E,
): ReportEvidencePage | E =>
  reads(c) || refused(page) || page.source !== "asset_stops"
    ? page
    : { ...page, rows: page.rows.map(olderEvent) };

export const monitorPinFor = <T extends object>(c: Context, answer: T): T => {
  if (reads(c) || !("data" in answer)) return answer;
  const { data } = answer as { data: { result?: ReportResult | null } };
  return data.result
    ? { ...answer, data: { ...data, result: olderResult(data.result) } }
    : answer;
};
