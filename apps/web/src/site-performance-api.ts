import {
  allocatedOrdersPath,
  parseAllocatedOrder,
  parsePurchaseRequests,
  purchaseRequestsPath,
} from "@hum/session";
import {
  readSiteApprovals,
  type SiteHomeReads,
  type SiteRead,
  siteReadRefused,
} from "@hum/session/site-home";
import {
  forSite,
  parseSiteBreakdown,
  parseSitePerformance,
} from "@hum/session/site-performance";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

/** The reads a site's performance on Home needs. It has no write. */
export function createSiteHomeReads(
  site: string,
  fetchImpl: Fetch = humFetch,
): SiteHomeReads {
  const call = createCaller(fetchImpl, parseReportError);
  const get = async <T>(
    path: string,
    parse: (body: unknown) => T,
  ): Promise<SiteRead<T>> => {
    const answer = await call(path, { method: "GET" }, parse);
    return answer.ok
      ? { kind: "ok", value: answer.value }
      : siteReadRefused(answer.error.error);
  };
  const path = `/api/sites/${encodeURIComponent(site)}/performance`;
  return {
    performance: () => get(path, forSite(site, parseSitePerformance)),
    breakdown: (measure) =>
      get(`${path}/${measure}`, forSite(site, parseSiteBreakdown)),
    approvals: () =>
      readSiteApprovals({
        page: (before) =>
          get(
            purchaseRequestsPath(site) +
              (before ? `?before=${encodeURIComponent(before)}` : ""),
            (body) => parsePurchaseRequests(body, site),
          ),
        order: (id) =>
          get(
            `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}`,
            (body) => parseAllocatedOrder(body, site, id),
          ),
      }),
  };
}
