import {
  type LabelKind,
  parseRequestCodes,
  type RequestCode,
} from "@hum/session";
import * as api from "./api-call.ts";

/** The `error` of a refused codes call. */
export type RequestCodesError =
  | { error: "not_allowed" }
  | { error: "not_found" }
  | { error: "signed_out" }
  | { error: "session_ended" };

function parseError(body: unknown): RequestCodesError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  switch (body.error) {
    case "not_allowed":
    case "not_found":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    default:
      return null;
  }
}

function parseCode(body: unknown): RequestCode {
  const [code] = parseRequestCodes({ codes: [body] });
  if (!code) throw new Error("no code");
  return code;
}

export type RequestCodesResult<T> = api.Result<T, RequestCodesError>;

export interface RequestLinksApi {
  codes(siteId: string): Promise<RequestCodesResult<RequestCode[]>>;
  setPaused(
    kind: LabelKind,
    id: string,
    paused: boolean,
  ): Promise<RequestCodesResult<RequestCode>>;
}

export function createRequestLinksApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): RequestLinksApi {
  const call = api.createCaller(fetchImpl, parseError);
  return {
    codes: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/request-codes`,
        { method: "GET" },
        parseRequestCodes,
      ),
    setPaused: (kind, id, paused) =>
      call(
        `/api/${kind === "asset" ? "assets" : "locations"}/${encodeURIComponent(id)}/requests-paused`,
        { method: "PUT", body: { paused } },
        parseCode,
      ),
  };
}
