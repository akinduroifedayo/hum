import {
  type AskApi,
  askFailure,
  parseAskReply,
  readAskQuestion,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createAskApi(fetchImpl: Fetch = humFetch): AskApi {
  const call = createCaller(fetchImpl, parseReportError);
  return {
    async ask(siteId, request) {
      // Keep the displayed wording in the conversation. Only fixed intents
      // are needed for the two first-week questions.
      const body =
        request.scope.source === "first_week"
          ? {
              ...request,
              questions: request.questions.map((text) => {
                const kind = readAskQuestion(text, request.scope)?.kind;
                return kind === "pms_off" || kind === "no_pm" ? kind : text;
              }),
            }
          : request;
      const result = await call(
        `/api/sites/${encodeURIComponent(siteId)}/ask`,
        { method: "POST", body },
        parseAskReply,
      );
      return result.ok ? result.value : askFailure(result.error.error);
    },
  };
}
