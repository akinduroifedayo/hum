import {
  type PmComplianceAnswer,
  type PmComplianceCyclesAnswer,
  parsePmComplianceAnswer,
  parsePmComplianceCyclesAnswer,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import {
  type PmComplianceRange,
  type PmComplianceScope,
  pmComplianceQuery,
} from "./pm-compliance-model.ts";
import type { PmError, PmResult } from "./pms-api.ts";

export type { PmComplianceAnswer, PmComplianceCyclesAnswer, PmResult };

export function createPmComplianceApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, (body): PmError | null =>
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
      ? { error: body.error }
      : null,
  );
  const base = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-compliance`;
  return {
    summary: (site: string, range: PmComplianceRange) =>
      call(
        `${base(site)}?${pmComplianceQuery(range)}`,
        { method: "GET" },
        parsePmComplianceAnswer,
      ),
    cycles: (
      site: string,
      range: PmComplianceRange,
      scope: PmComplianceScope,
    ) =>
      call(
        // i18n-ignore: an API path
        `${base(site)}/cycles?${pmComplianceQuery(range, scope)}`,
        { method: "GET" },
        parsePmComplianceCyclesAnswer,
      ),
  };
}

export type PmComplianceApi = ReturnType<typeof createPmComplianceApi>;
