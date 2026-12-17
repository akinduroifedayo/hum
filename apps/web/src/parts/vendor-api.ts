import { parseVendorFailure, partVendorApi } from "@hum/session";
import { createCaller, humFetch } from "../api-call.ts";

export function webPartVendorApi(siteId: string, partId: string) {
  const call = createCaller(humFetch, parseVendorFailure);
  return partVendorApi(
    async (path, request, parse) => {
      const answer = await call(path, request, parse);
      return answer.ok
        ? answer
        : answer.error.error === "no_connection" ||
            answer.error.error === "server_error"
          ? { ok: false, error: { error: "unreachable" } }
          : { ok: false, error: answer.error };
    },
    siteId,
    partId,
  );
}
