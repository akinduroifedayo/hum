import {
  monitorRefusal,
  parseMyRequests,
  parseRequestCodes,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import type { MyRequestsRead } from "./my-requests-controller.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createMyRequestsApi(site: string, fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const path = `/api/sites/${encodeURIComponent(site)}/my-requests`;
  return {
    async read(signal: AbortSignal): Promise<MyRequestsRead> {
      const res = await call(path, { method: "GET", signal }, (body) =>
        parseMyRequests(body, site),
      );
      return res.ok
        ? { kind: "ok", value: res.value }
        : monitorRefusal(res.error.error);
    },
    /** The places the person may report a problem at. */
    labels: () => call(`${path}/labels`, { method: "GET" }, parseRequestCodes),
  };
}
