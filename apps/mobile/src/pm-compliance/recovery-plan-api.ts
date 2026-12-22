import {
  type PmRecoveryAnswered,
  type PmRecoveryPlanApi,
  type PmRecoveryRefusal,
  parsePmRecoveryRefusal,
  parsePmRecoveryReview,
  parsePmRecoverySaved,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

const answered = <T>(
  answer: Answer<T, PmRecoveryRefusal>,
): PmRecoveryAnswered<T> =>
  answer.kind === "refused"
    ? { kind: "refused", refusal: answer.error }
    : answer;

export function recoveryPlanApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): PmRecoveryPlanApi {
  const call = apiCaller(baseUrl, parsePmRecoveryRefusal, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/pm-compliance/recovery`;
  const post = (body: unknown) =>
    ({ method: "POST", secret: true, token, body }) as const;
  return {
    review: async (request) =>
      answered(
        await call(`${path}/review`, post(request), parsePmRecoveryReview),
      ),
    confirm: async (request) =>
      answered(
        await call(`${path}/confirm`, post(request), parsePmRecoverySaved),
      ),
  };
}
