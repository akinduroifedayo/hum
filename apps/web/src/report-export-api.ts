import {
  parseReportExport,
  parseReportExportEntries,
  type ReportExport,
  type ReportExportEntry,
  type StartReportExport,
} from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";
import type { PmError } from "./pms-api.ts";

type Answer<T> = Promise<Result<T, PmError>>;

/** Exports of a ready run: start one, follow it until it is ready, then fetch its file. */
export function createReportExportApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, run: string, ...rest: string[]) =>
    [
      "/api/sites",
      ...[site, "report-runs", run, "exports", ...rest].map(encodeURIComponent),
    ].join("/");
  return {
    /** The person's exports of this run from any browser, the newest first. */
    list: (site: string, run: string): Answer<ReportExportEntry[]> =>
      call(at(site, run), { method: "GET" }, parseReportExportEntries),
    /** Repeat it with the same id after a lost answer: Hum makes one file. */
    start: (
      site: string,
      run: string,
      asked: StartReportExport,
    ): Answer<ReportExport> =>
      call(at(site, run), { method: "POST", body: asked }, parseReportExport),
    read: (site: string, run: string, id: string): Answer<ReportExport> =>
      call(at(site, run, id), { method: "GET" }, parseReportExport),
    cancel: (site: string, run: string, id: string): Answer<ReportExport> =>
      call(at(site, run, id, "cancel"), { method: "POST" }, parseReportExport),
    /**
     * The server checks access and logs it each time, so ask again rather
     * than keeping the file.
     */
    async file(site: string, run: string, id: string): Answer<Blob> {
      try {
        const res = await fetchImpl(at(site, run, id, "file"), {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (res.ok) return { ok: true, value: await res.blob() };
        const body: unknown = await res.json().catch(() => undefined);
        return {
          ok: false,
          error: parseReportError(body) ?? {
            error: "server_error",
            status: res.status,
          },
        };
      } catch {
        return { ok: false, error: { error: "no_connection" } };
      }
    },
  };
}
