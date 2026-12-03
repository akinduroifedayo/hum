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

/** A wake event queues one fresh check even if another check is underway. */
export function observeSession({
  check,
  canCheck,
  onLost,
}: {
  check: (signal: AbortSignal) => Promise<SessionStatus>;
  canCheck: () => boolean;
  onLost: (reason: SessionLoss) => void;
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
    if (
      !request.signal.aborted &&
      (answer === "signed_out" || answer === "session_ended")
    ) {
      stop();
      onLost(answer);
    } else if (queued) void run();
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
