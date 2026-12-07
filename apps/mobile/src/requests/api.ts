import { requestSuggestionOf } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

export function requestSuggestionsApi(server: string, options?: ApiOptions) {
  const call = apiCaller(server, () => null, options);
  return (token: string, siteId: string, requestId: string) =>
    call(
      `/api/sites/${encodeURIComponent(siteId)}/requests/${encodeURIComponent(requestId)}/suggestion`,
      // A JSON POST needs no browser Origin header. apiCaller sets the
      // content type only when a body is provided.
      { method: "POST", secret: true, token, body: {} },
      (body) =>
        typeof body === "object" && body !== null && "suggestion" in body
          ? requestSuggestionOf(body.suggestion)
          : null,
    );
}
