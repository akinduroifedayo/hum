import { parseVendorFailure, partVendorApi } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

export function phonePartVendorApi(
  baseUrl: string,
  token: string,
  options: ApiOptions,
) {
  const call = apiCaller(baseUrl, parseVendorFailure, options);
  return (siteId: string, partId: string) =>
    partVendorApi(
      async (path, request, parse) => {
        const answer = await call(
          path,
          { ...request, secret: true, token },
          parse,
        );
        switch (answer.kind) {
          case "ok":
            return { ok: true, value: answer.value };
          case "refused":
            return { ok: false, error: answer.error };
          case "unreachable":
            return { ok: false, error: { error: "unreachable" } };
        }
      },
      siteId,
      partId,
    );
}
