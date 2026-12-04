import { parseAuthError } from "./auth.ts";

export const SESSION_STATUS_PATH = "/api/session/status";
export const SESSION_CHECK_MS = 5_000;

export type SessionLoss = "signed_out" | "session_ended";
export type SessionStatus = "active" | "unreachable" | SessionLoss;

export async function checkSessionStatus(
  send: () => Promise<Response>,
): Promise<SessionStatus> {
  try {
    const response = await send();
    if (response.status === 204) return "active";
    if (response.status === 401) {
      const error = parseAuthError(await response.json())?.error;
      if (error === "signed_out" || error === "session_ended") return error;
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
    if (status === "signed_out" || status === "session_ended") {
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
