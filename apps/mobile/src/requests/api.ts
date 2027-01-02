import { requestSuggestionOf } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

export function requestSuggestionsApi(server: string, options?: ApiOptions) {
  const call = apiCaller(
    server,
    // The one refusal that speaks for this request alone: it was decided.
    (body) =>
      (body as { error?: unknown } | undefined)?.error === "not_found"
        ? ("not_found" as const)
        : null,
    options,
  );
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
