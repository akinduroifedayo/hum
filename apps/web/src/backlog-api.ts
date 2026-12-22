import { parseBacklog } from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createBacklogApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  return {
    read: (site: string) =>
      call(
        `/api/sites/${encodeURIComponent(site)}/backlog`,
        { method: "GET" },
        parseBacklog,
      ),
  };
}
