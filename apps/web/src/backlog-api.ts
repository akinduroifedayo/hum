import {
  type BacklogLimits,
  parseBacklog,
  parseBacklogCauseAnswer,
  parseBacklogChange,
  parseBacklogLimits,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

/** The two instants a Backlog change compares. */
export interface BacklogRange {
  from: string;
  to: string;
}

export function createBacklogApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const base = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/backlog`;
  const limitsPath = (site: string) => `${base(site)}-limits`;
  return {
    read: (site: string) => call(base(site), { method: "GET" }, parseBacklog),
    /** Compares the dates in `range`, or the last 7 days without one. */
    change: (site: string, range: BacklogRange | null = null) =>
      call(
        `${base(site)}/change${range ? `?${new URLSearchParams({ from: range.from, to: range.to })}` : ""}`,
        { method: "GET" },
        parseBacklogChange,
      ),
    dismiss: (site: string, as_of: string) =>
      call(
        `${base(site)}/dismissal`,
        { method: "PUT", body: { as_of } },
        () => null,
      ),
    setInsights: (site: string, hidden: boolean) =>
      call(
        `${base(site)}/insights`,
        { method: "PUT", body: { hidden } },
        () => null,
      ),
    causes: (site: string, from: string, to: string) =>
      call(
        `${base(site)}/causes`,
        { method: "POST", body: { from, to } },
        parseBacklogCauseAnswer,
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
