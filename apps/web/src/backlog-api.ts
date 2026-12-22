import {
  type BacklogLimits,
  parseBacklog,
  parseBacklogCauseAnswer,
  parseBacklogChange,
  parseBacklogFollowUpAnswer,
  parseBacklogLimits,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createBacklogApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const base = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/backlog`;
  const limitsPath = (site: string) => `${base(site)}-limits`;
  return {
    read: (site: string) => call(base(site), { method: "GET" }, parseBacklog),
    change: (site: string) =>
      call(`${base(site)}/change`, { method: "GET" }, parseBacklogChange),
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
    followUp: (site: string, question: string) =>
      call(
        `${base(site)}/follow-up`,
        { method: "POST", body: { question } },
        parseBacklogFollowUpAnswer,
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
