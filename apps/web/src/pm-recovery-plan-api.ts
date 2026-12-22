import {
  type PmRecoveryAnswered,
  type PmRecoveryPlanApi,
  type PmRecoveryRefusal,
  parsePmRecoveryRefusal,
  parsePmRecoveryReview,
  parsePmRecoverySaved,
} from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";

function answered<T>(
  result: Result<T, PmRecoveryRefusal>,
): PmRecoveryAnswered<T> {
  if (result.ok) return { kind: "ok", value: result.value };
  return "review" in result.error
    ? { kind: "refused", refusal: result.error }
    : { kind: "unreachable" };
}

export function createPmRecoveryPlanApi(
  site: string,
  fetchImpl: Fetch = humFetch,
): PmRecoveryPlanApi {
  const call = createCaller(fetchImpl, parsePmRecoveryRefusal);
  const base = `/api/sites/${encodeURIComponent(site)}/pm-compliance/recovery`;
  return {
    review: async (body) =>
      answered(
        await call(
          `${base}/review`,
          { method: "POST", body },
          parsePmRecoveryReview,
        ),
      ),
    confirm: async (body) =>
      answered(
        await call(
          `${base}/confirm`,
          { method: "POST", body },
          parsePmRecoverySaved,
        ),
      ),
  };
}
