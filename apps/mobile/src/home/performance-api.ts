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
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { parseError } from "../pm-compliance/api.ts";

/** The reads a site's performance on Home needs. It has no write. */
export function siteHomeReads(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): SiteHomeReads {
  const call = apiCaller(baseUrl, parseError, options);
  const get = async <T>(
    path: string,
    parse: (body: unknown) => T,
  ): Promise<SiteRead<T>> => {
    const answer = await call(
      path,
      { method: "GET", secret: true, token },
      parse,
    );
    switch (answer.kind) {
      case "ok":
        return answer;
      case "refused":
        return siteReadRefused(answer.error.error);
      case "unreachable":
        return { kind: "failed" };
    }
  };
  const path = `/api/sites/${encodeURIComponent(siteId)}/performance`;
  return {
    performance: () => get(path, forSite(siteId, parseSitePerformance)),
    breakdown: (measure) =>
      get(`${path}/${measure}`, forSite(siteId, parseSiteBreakdown)),
    approvals: () =>
      readSiteApprovals({
        page: (before) =>
          get(
            purchaseRequestsPath(siteId) +
              (before ? `?before=${encodeURIComponent(before)}` : ""),
            (body) => parsePurchaseRequests(body, siteId),
          ),
        order: (id) =>
          get(
            `${allocatedOrdersPath(siteId)}/${encodeURIComponent(id)}`,
            (body) => parseAllocatedOrder(body, siteId, id),
          ),
      }),
  };
}
