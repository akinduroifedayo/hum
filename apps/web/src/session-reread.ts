import type { SessionView } from "@hum/session";
import type { Result } from "./auth-api.ts";

/**
 * Passes on each answer about the session, except one asked for before an
 * answer already in place: it could bring back roles taken away since.
 * True once the server has confirmed the session as of the ask, or later.
 */
export function createSessionReread(
  answered: (result: Result<SessionView>) => void,
) {
  let asked = 0;
  let confirmed = 0;
  return async (read: () => Promise<Result<SessionView>>): Promise<boolean> => {
    asked += 1;
    const turn = asked;
    const result = await read();
    if (turn < confirmed) return true;
    if (result.ok) confirmed = turn;
    answered(result);
    return result.ok;
  };
}
