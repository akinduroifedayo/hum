import type { SessionView } from "@hum/session";
import type { Result } from "./auth-api.ts";
import type { AuthEvent } from "./auth-model.ts";

/**
 * Passes on each answer about one sign-in's session, except one asked for
 * before an answer already in place: it could bring back roles taken away
 * since. Each answer names its sign-in, so the reducer drops it once another
 * sign-in has taken over.
 * True once the server has confirmed the session as of the ask, or later.
 */
export function createSessionReread(
  signInId: number,
  dispatch: (event: Extract<AuthEvent, { type: "session_reread" }>) => void,
) {
  let asked = 0;
  let confirmed = 0;
  return async (read: () => Promise<Result<SessionView>>): Promise<boolean> => {
    asked += 1;
    const turn = asked;
    const result = await read();
    if (turn < confirmed) return true;
    if (result.ok) confirmed = turn;
    dispatch({ type: "session_reread", signInId, result });
    return result.ok;
  };
}
