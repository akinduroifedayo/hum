import {
  parseReportDeliveries,
  parseReportSchedule,
  parseReportSchedulePreview,
  parseReportSchedules,
  type ReportScheduleSettings,
  type SaveReportSchedule,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "../../api-call.ts";
import { parseReportError } from "../../pm-compliance-api.ts";

/** A saved report's emailed schedules, for its owner. */
export function createReportScheduleApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, report: string, ...rest: string[]) =>
    [
      "/api/sites",
      ...[site, "reports", report, "schedules", ...rest].map(
        encodeURIComponent,
      ),
    ].join("/");
  return {
    list: (site: string, report: string) =>
      call(at(site, report), { method: "GET" }, parseReportSchedules),
    /** What these settings would send now. Saves and sends nothing. */
    preview: (site: string, report: string, settings: ReportScheduleSettings) =>
      call(
        at(site, report, "preview"),
        { method: "POST", body: settings },
        parseReportSchedulePreview,
      ),
    /** Keep one id for a schedule, so a repeat after a lost answer is safe. */
    save: (
      site: string,
      report: string,
      id: string,
      schedule: SaveReportSchedule,
    ) =>
      call(
        at(site, report, id),
        { method: "PUT", body: schedule },
        parseReportSchedule,
      ),
    pause: (site: string, report: string, id: string) =>
      call(
        at(site, report, id, "pause"),
        { method: "POST" },
        parseReportSchedule,
      ),
    resume: (site: string, report: string, id: string) =>
      call(
        at(site, report, id, "resume"),
        { method: "POST" },
        parseReportSchedule,
      ),
    deliveries: (site: string, report: string, id: string) =>
      call(
        at(site, report, id, "deliveries"),
        { method: "GET" },
        parseReportDeliveries,
      ),
    /** Queues one failed email again and answers with the whole log. */
    retry: (site: string, report: string, id: string, delivery: string) =>
      call(
        at(site, report, id, "deliveries", delivery, "retry"),
        { method: "POST" },
        parseReportDeliveries,
      ),
  };
}
