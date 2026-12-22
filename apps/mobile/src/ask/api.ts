import { type AskApi, askFailure, parseAskReply } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { monitorApi } from "../home/monitor-api.ts";
import { parseError } from "../pm-compliance/api.ts";
import { customReportApi } from "../reports/custom-report-api.ts";
import type { ChartReads } from "./chart-source.ts";

export interface PhoneAskApi extends AskApi {
  /** What a conversation about one of the site's charts is checked against. */
  charts(siteId: string): ChartReads;
}

export function askApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): PhoneAskApi {
  const call = apiCaller(baseUrl, parseError, options);
  return {
    charts: (siteId) => ({
      open: customReportApi(baseUrl, token, siteId, options).open,
      pin: monitorApi(baseUrl, token, siteId, options).pin,
    }),
    async ask(siteId, request) {
      const answer = await call(
        `/api/sites/${encodeURIComponent(siteId)}/ask`,
        { method: "POST", secret: true, token, body: request },
        parseAskReply,
      );
      if (answer.kind === "ok") return answer.value;
      return answer.kind === "refused"
        ? askFailure(answer.error.error)
        : { state: "unverified" };
    },
  };
}
