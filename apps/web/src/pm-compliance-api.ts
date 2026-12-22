import {
  type PmComplianceFilters,
  parsePmComplianceAnswer,
  parsePmComplianceCyclesAnswer,
  parsePmRecoveryAnswer,
  pmComplianceSummaryQuery,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { pmComplianceCyclesQuery } from "./pm-compliance-filters.ts";
import type {
  PmComplianceRange,
  PmComplianceScope,
} from "./pm-compliance-model.ts";
import type { PmError } from "./pms-api.ts";

export const parseReportError = (body: unknown): PmError | null =>
  typeof body === "object" &&
  body !== null &&
  "error" in body &&
  typeof body.error === "string"
    ? { error: body.error }
    : null;

export function createPmComplianceApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const base = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-compliance`;
  return {
    summary: (
      site: string,
      range: PmComplianceRange,
      filters?: PmComplianceFilters,
    ) =>
      call(
        `${base(site)}?${pmComplianceSummaryQuery(range, filters)}`,
        { method: "GET" },
        parsePmComplianceAnswer,
      ),
    cycles: (
      site: string,
      range: PmComplianceRange,
      scope: PmComplianceScope,
      filters?: PmComplianceFilters,
    ) =>
      call(
        // i18n-ignore: an API path
        `${base(site)}/cycles?${pmComplianceCyclesQuery(range, scope, filters)}`,
        { method: "GET" },
        parsePmComplianceCyclesAnswer,
      ),
    recovery: (site: string) =>
      call(`${base(site)}/recovery`, { method: "GET" }, parsePmRecoveryAnswer),
  };
}
