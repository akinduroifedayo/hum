import {
  readCostAccess,
  SESSION_STATUS_PATH,
  sessionLabourPath,
} from "@hum/session";
import { humFetch } from "./api-call.ts";
import { askLabourWatched } from "./labour-open.ts";

/**
 * The check that the session is still open. While Cost is on screen it also
 * asks whether its reader may still have it, and with how much of labour. An
 * answer that doesn't say, from an older server or none at all, changes nothing.
 */
export async function askSessionStatus(signal: AbortSignal): Promise<Response> {
  const watched = askLabourWatched();
  const answer = await humFetch(
    watched ? sessionLabourPath(watched.siteId) : SESSION_STATUS_PATH,
    { credentials: "same-origin", signal },
  );
  if (watched && answer.status === 204 && !signal.aborted) {
    const access = readCostAccess(answer.headers);
    if (access) watched.hear(access);
  }
  return answer;
}
