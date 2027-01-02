import { urgencySuggestionOf } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type AiGateway, aiPeriod, stillUsable } from "./ai.ts";

const feature = "triage_suggestions";

interface UrgencyEvidence {
  description: string;
  asset: string | null;
  location: string;
}

/** The urgency operation over the self-hosted compatibility protocol. */
export function requestUrgencyGateway(gateway: AiGateway) {
  return {
    ready: (site: string) => gateway.ready(site, feature),
    period: (pool: Pool, site: string) => aiPeriod(pool, site, [feature]),
    async classify(site: string, evidence: UrgencyEvidence) {
      const answer = await gateway.send(site, feature, {
        request_text: evidence.description,
        place:
          evidence.asset === null
            ? [evidence.location]
            : [evidence.asset, evidence.location],
      });
      if (!answer.sent || answer.status < 200 || answer.status >= 300)
        return null;

      return {
        urgency: urgencySuggestionOf(answer.body),
        // Recheck the original gateway answer in the transaction that keeps it.
        stillUsable: async (client: PoolClient) =>
          (await stillUsable(answer, client)).sent,
      };
    },
  };
}
