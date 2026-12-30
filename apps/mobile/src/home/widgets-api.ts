import {
  type HomeFilterChanges,
  type HomeFilters,
  type HomeWidget,
  parseHomeFilters,
  parseHomeWidget,
  parseHomeWidgets,
  parseReportEvidencePage,
  parseReportRun,
  type ReportEvidenceAsk,
  type ReportEvidencePage,
  type ReportRun,
  type SaveHomeWidget,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { humFetch, readingStops } from "../auth/server.ts";
import {
  type ComplianceError as HomeWidgetError,
  parseError,
} from "../pm-compliance/api.ts";

export interface HomeWidgetsApi {
  list(): Promise<Answer<HomeWidget[], HomeWidgetError>>;
  save(
    id: string,
    widget: SaveHomeWidget,
  ): Promise<Answer<HomeWidget, HomeWidgetError>>;
  filters(): Promise<Answer<HomeFilters, HomeWidgetError>>;
  setFilters(
    filters: HomeFilterChanges,
  ): Promise<Answer<HomeFilters, HomeWidgetError>>;
  /** Prepares results for widgets and report pins, by id. Repeat it with the same id after a lost answer. */
  start(
    run: string,
    widgets: readonly string[],
  ): Promise<Answer<ReportRun, HomeWidgetError>>;
  run(id: string): Promise<Answer<ReportRun, HomeWidgetError>>;
  /** Hum prepares one run at a time per person, so stop one nobody waits for. */
  cancel(id: string): Promise<Answer<ReportRun, HomeWidgetError>>;
  /** The records behind one widget, or behind one of its groups. */
  evidence(
    run: string,
    widget: string,
    ask: ReportEvidenceAsk,
  ): Promise<Answer<ReportEvidencePage, HomeWidgetError>>;
}

export function homeWidgetsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): HomeWidgetsApi {
  const call = apiCaller(baseUrl, parseError, {
    ...options,
    fetch: readingStops(options.fetch ?? humFetch),
  });
  const at = (...rest: string[]) =>
    ["/api/sites", ...[siteId, ...rest].map(encodeURIComponent)].join("/");
  const get = <T>(path: string, parse: (body: unknown) => T) =>
    call(path, { method: "GET", secret: true, token }, parse);
  return {
    list: () => get(at("home-widgets"), parseHomeWidgets),
    save: (id, widget) =>
      call(
        at("home-widgets", id),
        { method: "PUT", secret: true, token, body: widget },
        parseHomeWidget,
      ),
    filters: () => get(at("home-filters"), parseHomeFilters),
    setFilters: (filters) =>
      call(
        at("home-filters"),
        { method: "PATCH", secret: true, token, body: { filters } },
        parseHomeFilters,
      ),
    start: (id, widgets) =>
      call(
        at("report-runs"),
        {
          method: "POST",
          secret: true,
          token,
          body: { id, source: { kind: "home", widgets } },
        },
        parseReportRun,
      ),
    run: (id) => get(at("report-runs", id), parseReportRun),
    cancel: (id) =>
      call(
        at("report-runs", id, "cancel"),
        { method: "POST", secret: true, token },
        parseReportRun,
      ),
    evidence: (run, widget, { group, from, limit }) => {
      const query = new URLSearchParams({
        chart: widget,
        from: String(from),
        limit: String(limit),
      });
      if (group) query.set("group", group.key ?? "");
      return get(
        `${at("report-runs", run, "evidence")}?${query}`,
        parseReportEvidencePage,
      );
    },
  };
}
