import {
  type CostPageAnswer,
  parseCostPageAnswer,
} from "@hum/session/cost-page";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type ComplianceError, parseError } from "../pm-compliance/api.ts";

export interface CostApi {
  /** Both periods in one answer, as `costPageQuery` asks for them. */
  read(asked: string): Promise<Answer<CostPageAnswer, ComplianceError>>;
}

export function costReportApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): CostApi {
  const call = apiCaller(baseUrl, parseError, options);
  // i18n-ignore: an API path
  const path = `/api/sites/${encodeURIComponent(siteId)}/cost-report`;
  return {
    read: (asked) =>
      call(
        `${path}?${asked}`,
        { method: "GET", secret: true, token },
        parseCostPageAnswer,
      ),
  };
}
