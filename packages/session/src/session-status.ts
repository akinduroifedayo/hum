import { parseAuthError } from "./auth.ts";
import type { GuestEndReason } from "./guests.ts";
import { type CostAccess, readLabourView } from "./labour-cost.ts";

export const SESSION_STATUS_PATH = "/api/session/status";
/** Answers with the session's current roles, and like the status isn't activity. */
export const SESSION_ACCESS_PATH = `${SESSION_STATUS_PATH}?view=1`;
/**
 * The session check naming the site whose Cost page is on screen. Its answer
 * then says in `SESSION_LABOUR_HEADER` how much of that site's labour the
 * reader sees now, as a `LabourView`, with their `COST_ACCESS_HEADER`; or
 * `refused` alone where Hum would refuse them the Cost page.
 */
export const sessionLabourPath = (siteId: string) =>
  `${SESSION_STATUS_PATH}?site=${encodeURIComponent(siteId)}`;
export const SESSION_LABOUR_HEADER = "x-hum-labour";
/**
 * The mark of the access an answer was given under: the same while nothing
 * that decides what the reader may see has changed, and never the same again.
 * The web sends it as `1` with a Cost read to be told.
 */
export const COST_ACCESS_HEADER = "x-hum-cost-access";

/** What a session check's answer says of Cost; null when it says nothing. */
export function readCostAccess(headers: Headers): CostAccess | null {
  const said = headers.get(SESSION_LABOUR_HEADER);
  if (said === "refused") return said;
  const labour = readLabourView(said);
  return labour && { labour, stamp: headers.get(COST_ACCESS_HEADER) };
}
/** Sent as `1` on a read a screen's timer asked for, so it isn't activity either. */
export const AUTOMATIC_READ_HEADER = "x-hum-automatic-read";
export const SESSION_CHECK_MS = 5_000;

/** A guest's access ended (#176), and why; it carries no record content. */
export interface GuestAccessEnded {
  guest_access_ended: GuestEndReason;
}

export type SessionLoss = "signed_out" | "session_ended" | GuestAccessEnded;
export type SessionStatus = "active" | "unreachable" | SessionLoss;

/** The loss a 401's error names, or null when it names none. */
export function sessionLossOf(
  error: ReturnType<typeof parseAuthError>,
): SessionLoss | null {
  if (error?.error === "signed_out" || error?.error === "session_ended")
    return error.error;
  if (error?.error === "guest_access_ended")
    return { guest_access_ended: error.reason };
  return null;
}

export async function checkSessionStatus(
  send: () => Promise<Response>,
): Promise<SessionStatus> {
  try {
    const response = await send();
    if (response.status === 204) return "active";
    if (response.status === 401) {
      const loss = sessionLossOf(parseAuthError(await response.json()));
      if (loss) return loss;
    }
  } catch {
    return "unreachable";
  }
  return "unreachable";
}

/**
 * A wake event queues one fresh check even if another check is underway.
 * Each finished check that keeps the session reports whether the server answered.
 */
export function observeSession({
  check,
  canCheck,
  onLost,
  onReachability,
}: {
  check: (signal: AbortSignal) => Promise<SessionStatus>;
  canCheck: () => boolean;
  onLost: (reason: SessionLoss) => void;
  onReachability?: (reachable: boolean) => void;
}) {
  let stopped = false;
  let inFlight: AbortController | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let queued = false;

  const run = async () => {
    if (stopped || inFlight || !canCheck()) return;
    queued = false;
    const request = new AbortController();
    inFlight = request;
    deadline = setTimeout(() => request.abort(), SESSION_CHECK_MS);
    const answer = await check(request.signal);
    clearTimeout(deadline);
    inFlight = undefined;
    if (stopped) return;
    const status = request.signal.aborted ? "unreachable" : answer;
    if (status !== "active" && status !== "unreachable") {
      stop();
      onLost(status);
      return;
    }
    onReachability?.(status === "active");
    if (queued) void run();
  };

  const timer = setInterval(() => void run(), SESSION_CHECK_MS);
  function stop() {
    stopped = true;
    clearInterval(timer);
    clearTimeout(deadline);
    inFlight?.abort();
  }
  void run();

  return {
    wake() {
      if (inFlight) queued = true;
      else void run();
    },
    stop,
  };
}
