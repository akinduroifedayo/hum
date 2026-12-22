import {
  type PmComplianceAnswer,
  type PmComplianceCyclesAnswer,
  type PmComplianceFilters,
  type PmRecoveryAnswer,
  parsePmComplianceAnswer,
  parsePmComplianceCyclesAnswer,
  parsePmRecoveryAnswer,
  pmComplianceSummaryQuery,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type PmComplianceRange,
  type PmComplianceScope,
  rangeQuery,
} from "./model.ts";

export type ComplianceError = { error: string };

export interface ComplianceApi {
  summary(
    range: PmComplianceRange,
    filters?: PmComplianceFilters,
  ): Promise<Answer<PmComplianceAnswer, ComplianceError>>;
  cycles(
    range: PmComplianceRange,
    scope: PmComplianceScope,
  ): Promise<Answer<PmComplianceCyclesAnswer, ComplianceError>>;
  recovery(): Promise<Answer<PmRecoveryAnswer, ComplianceError>>;
}

export function parseError(body: unknown): ComplianceError | null {
  if (typeof body !== "object" || body === null) return null;
  const { error } = body as Record<string, unknown>;
  return typeof error === "string" ? { error } : null;
}

export function complianceApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): ComplianceApi {
  const call = apiCaller(baseUrl, parseError, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/pm-compliance`;
  return {
    summary: (range, filters) =>
      call(
        `${path}?${pmComplianceSummaryQuery(range, filters)}`,
        { method: "GET", secret: true, token },
        parsePmComplianceAnswer,
      ),
    cycles: (range, scope) =>
      call(
        // i18n-ignore: an API path
        `${path}/cycles?${rangeQuery(range, scope)}`,
        { method: "GET", secret: true, token },
        parsePmComplianceCyclesAnswer,
      ),
    recovery: () =>
      call(
        `${path}/recovery`,
        { method: "GET", secret: true, token },
        parsePmRecoveryAnswer,
      ),
  };
}
