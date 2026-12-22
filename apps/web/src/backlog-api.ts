import {
  type BacklogLimits,
  parseBacklog,
  parseBacklogLimits,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createBacklogApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const limitsPath = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/backlog-limits`;
  return {
    read: (site: string) =>
      call(
        `/api/sites/${encodeURIComponent(site)}/backlog`,
        { method: "GET" },
        parseBacklog,
      ),
    limits: (site: string) =>
      call(limitsPath(site), { method: "GET" }, parseBacklogLimits),
    /** Sends only the limits named, so another Admin's change to the other stays. */
    saveLimits: (site: string, limits: Partial<BacklogLimits>) =>
      call(
        limitsPath(site),
        { method: "PATCH", body: limits },
        parseBacklogLimits,
      ),
  };
}
