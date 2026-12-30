import {
  type BacklogHistory,
  parseBacklogHistory,
  parseReportExport,
  parseReportRun,
  type ReportExport,
  type ReportRun,
  type StartReportExport,
  type StartReportRun,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  credentialFetch,
  devBuild,
  humFetch,
  readingStops,
} from "../auth/server.ts";
import { isCsvType } from "../labour/api.ts";
import { type ComplianceError, parseError } from "../pm-compliance/api.ts";

// One answer carries up to 24 whole Backlogs.
const HISTORY_TIMEOUT_MS = 30_000;
const FILE_TIMEOUT_MS = 60_000;

type Reply<T> = Promise<Answer<T, ComplianceError>>;

export interface ReportRunsApi {
  /** Repeat it with the same id after a lost answer: Hum starts one run. */
  start(run: StartReportRun): Reply<ReportRun>;
  read(run: string): Reply<ReportRun>;
  cancel(run: string): Reply<ReportRun>;
  startExport(run: string, asked: StartReportExport): Reply<ReportExport>;
  readExport(run: string, id: string): Reply<ReportExport>;
  cancelExport(run: string, id: string): Reply<ReportExport>;
  /** The CSV in memory only. Hum checks access each time it is asked. */
  csv(run: string, id: string): Reply<string>;
}

export interface OverviewApi {
  /**
   * Backlog as it was at each of 1 to 24 instants, in the order asked, or why
   * Hum has no record of one.
   */
  history(
    instants: readonly string[],
    signal?: AbortSignal,
  ): Reply<BacklogHistory>;
  runs: ReportRunsApi;
}

export function overviewApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): OverviewApi {
  const call = apiCaller(baseUrl, parseError, {
    ...options,
    fetch: readingStops(options.fetch ?? humFetch),
  });
  const callHistory = apiCaller(baseUrl, parseError, {
    ...options,
    timeoutMs: options.timeoutMs ?? HISTORY_TIMEOUT_MS,
  });
  const send = credentialFetch(baseUrl, devBuild, options.fetch ?? humFetch);
  const path = (...rest: string[]) =>
    ["/api/sites", ...[siteId, ...rest].map(encodeURIComponent)].join("/");
  const signed = { secret: true, token };
  const run = (id: string, ...rest: string[]) =>
    path("report-runs", id, ...rest);
  return {
    history: (instants, signal) =>
      callHistory(
        path("backlog", "history"),
        { method: "POST", ...signed, body: { instants }, signal },
        (body) => parseBacklogHistory(body, instants),
      ),
    runs: {
      start: (asked) =>
        call(
          path("report-runs"),
          { method: "POST", ...signed, body: asked },
          parseReportRun,
        ),
      read: (id) => call(run(id), { method: "GET", ...signed }, parseReportRun),
      cancel: (id) =>
        call(run(id, "cancel"), { method: "POST", ...signed }, parseReportRun),
      startExport: (id, asked) =>
        call(
          run(id, "exports"),
          { method: "POST", ...signed, body: asked },
          parseReportExport,
        ),
      readExport: (id, file) =>
        call(
          run(id, "exports", file),
          { method: "GET", ...signed },
          parseReportExport,
        ),
      cancelExport: (id, file) =>
        call(
          run(id, "exports", file, "cancel"),
          { method: "POST", ...signed },
          parseReportExport,
        ),
      csv: async (id, file) => {
        const abort = new AbortController();
        const timer = setTimeout(
          () => abort.abort(),
          options.timeoutMs ?? FILE_TIMEOUT_MS,
        );
        const url = `${baseUrl}${run(id, "exports", file, "file")}`;
        try {
          const res = await send(url, {
            method: "GET",
            signal: abort.signal,
            headers: {
              accept: "text/csv, application/json",
              // i18n-ignore: HTTP authorization scheme
              authorization: `Bearer ${token}`,
            },
          });
          if (!res.ok) {
            const body: unknown = await res.json().catch(() => undefined);
            const error = res.status < 500 ? parseError(body) : null;
            return error ? { kind: "refused", error } : { kind: "unreachable" };
          }
          return isCsvType(res.headers.get("content-type"))
            ? { kind: "ok", value: await res.text() }
            : { kind: "unreachable" };
        } catch {
          return { kind: "unreachable" };
        } finally {
          clearTimeout(timer);
        }
      },
    },
  };
}
