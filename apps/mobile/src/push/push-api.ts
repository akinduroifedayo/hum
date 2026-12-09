import {
  isPushMode,
  isPushScope,
  notificationSettingsPath,
  type PushMode,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import type { DeviceRegistration } from "./registration.ts";

/**
 * The push routes from a phone session (#414). Every call carries the
 * session token, so `apiCaller` sends it only where `mayCarryCredentials`
 * allows.
 */

export type PushRefusal = {
  error:
    | "no_inbox"
    | "not_phone"
    | "bad_request"
    | "not_found"
    | "forbidden"
    | "signed_out"
    | "session_ended";
};

const REFUSALS: readonly PushRefusal["error"][] = [
  "no_inbox",
  "not_phone",
  "bad_request",
  "not_found",
  "forbidden",
  "signed_out",
  "session_ended",
];

function parsePushRefusal(body: unknown): PushRefusal | null {
  const error =
    typeof body === "object" && body !== null && "error" in body
      ? body.error
      : undefined;
  return REFUSALS.find((e) => e === error) ? ({ error } as PushRefusal) : null;
}

/** Only the field registration needs from the person's notification settings. */
function parsePushMode(body: unknown): PushMode | null {
  const mode =
    typeof body === "object" && body !== null && "push_mode" in body
      ? body.push_mode
      : null;
  if (mode === null || mode === undefined) return null;
  if (!isPushMode(mode)) throw new Error("not a push mode");
  return mode;
}

export interface PushApi {
  /** The server's push mode as this person's settings show it; null on Hum Cloud. */
  mode(siteId: string): Promise<Answer<PushMode | null, PushRefusal>>;
  register(
    body: DeviceRegistration,
  ): Promise<Answer<string | null, PushRefusal>>;
  unregister(): Promise<Answer<undefined, PushRefusal>>;
  /** The wake's answer as Hum sent it; `decide` judges it. */
  wake(wakeId: string): Promise<Answer<unknown, PushRefusal>>;
}

export function pushApi(
  server: string,
  token: string,
  options: ApiOptions = {},
): PushApi {
  const call = apiCaller(server, parsePushRefusal, options);
  return {
    mode: (siteId) =>
      call(
        notificationSettingsPath(siteId),
        { method: "GET", secret: true, token },
        parsePushMode,
      ),
    register: (body) =>
      call(
        "/api/push/device",
        { method: "POST", secret: true, token, body },
        (answer) =>
          typeof answer === "object" &&
          answer !== null &&
          "scope" in answer &&
          isPushScope(answer.scope)
            ? answer.scope
            : null,
      ),
    unregister: () =>
      call(
        "/api/push/device",
        { method: "DELETE", secret: true, token },
        () => undefined,
      ),
    wake: (wakeId) =>
      call(
        `/api/push/wakes/${encodeURIComponent(wakeId)}`,
        { method: "GET", secret: true, token },
        (body) => body,
      ),
  };
}
