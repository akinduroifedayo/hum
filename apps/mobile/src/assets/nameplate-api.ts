import { parseNameplateReading } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

export function nameplateApi(
  server: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(
    server,
    (body) => {
      if (typeof body !== "object" || body === null || !("error" in body))
        return null;
      return body.error === "ai_off" ||
        body.error === "signed_out" ||
        body.error === "session_ended" ||
        body.error === "photo_too_large"
        ? body.error
        : null;
    },
    options,
  );
  const path = `/api/sites/${encodeURIComponent(siteId)}/nameplate-reads`;
  const read = (source: { photo: string } | { flag_id: string }) =>
    call(
      path,
      { method: "POST", secret: true, token, body: source },
      (body) => {
        const reading = parseNameplateReading(
          typeof body === "object" && body !== null && "reading" in body
            ? body.reading
            : null,
        );
        if (reading.site_id !== siteId)
          throw new Error("Wrong site for nameplate reading");
        return reading;
      },
    );
  return {
    availability: () =>
      call(
        `${path}/availability`,
        { method: "GET", secret: true, token },
        (body) => {
          if (
            typeof body !== "object" ||
            body === null ||
            !("reading" in body) ||
            typeof body.reading !== "boolean"
          )
            throw new Error("Invalid nameplate availability");
          return body.reading;
        },
      ),
    read: (photo: string) => read({ photo }),
    readFromFlag: (id: string) => read({ flag_id: id }),
  };
}

export type NameplateApi = ReturnType<typeof nameplateApi>;
