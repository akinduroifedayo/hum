import type { MatchAnswer } from "@hum/session";
import type { Result } from "./api-call.ts";
import type { PublicError } from "./requests-api.ts";

/**
 * What a read for `Similar requests` came to (#1693). Every refusal is
 * `gone`: the person is told nothing about why. Only a read that never got a
 * usable answer can be tried again.
 */
export function matchAnswer<T>(result: Result<T, PublicError>): MatchAnswer<T> {
  if (result.ok) return { kind: "ok", value: result.value };
  const { error } = result.error;
  return error === "no_connection" || error === "server_error"
    ? { kind: "failed" }
    : { kind: "gone" };
}
