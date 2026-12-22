import { type AskApi, askFailure, parseAskReply } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { parseError } from "../pm-compliance/api.ts";

export function askApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): AskApi {
  const call = apiCaller(baseUrl, parseError, options);
  return {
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
