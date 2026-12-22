import { type AskApi, askFailure, parseAskReply } from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createAskApi(fetchImpl: Fetch = humFetch): AskApi {
  const call = createCaller(fetchImpl, parseReportError);
  return {
    async ask(siteId, request) {
      const result = await call(
        `/api/sites/${encodeURIComponent(siteId)}/ask`,
        { method: "POST", body: request },
        parseAskReply,
      );
      return result.ok ? result.value : askFailure(result.error.error);
    },
  };
}
