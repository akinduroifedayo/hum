import { useEffect, useRef, useState } from "react";
import { CITED_WAIT_MS } from "../ask/session.ts";

/** Why a job didn't open. `left`: the person went somewhere else first. */
export type JobWaitEnd = "access" | "late" | "left" | "offline";

export interface JobWait<Open> {
  open: Open;
  /** The person, site and roles it was asked for under. */
  scope: string | null;
  /** The screen it was asked for from. */
  place: string | null;
}

export interface JobWaitNow<Open> {
  /** Null while this phone can't show the site's jobs. */
  scope: string | null;
  /** Null while something covers the tab. */
  place: string | null;
  online: boolean;
  holds: (id: string) => boolean;
  onFetch: () => void;
  onWait: () => void;
  onOpen: (open: Open) => void;
  onEnd: (why: JobWaitEnd, wait: JobWait<Open>) => void;
}

function jobStep(
  wait: JobWait<{ id: string }>,
  now: Pick<JobWaitNow<unknown>, "scope" | "place" | "online" | "holds">,
): "open" | "wait" | Exclude<JobWaitEnd, "late"> {
  if (wait.scope !== now.scope) return "access";
  if (wait.place !== now.place) return "left";
  if (now.holds(wait.open.id)) return "open";
  return now.online ? "wait" : "offline";
}

/**
 * Opens a job Hum listed. One this phone lacks is synced first and opens when
 * it arrives, while the person, site, roles and screen stay as they were.
 */
export function useJobWait<Open extends { id: string }>(
  now: JobWaitNow<Open>,
): {
  ask: (open: Open, place: string) => void;
  retry: (wait: JobWait<Open>) => void;
} {
  const [wait, setWait] = useState<JobWait<Open> | null>(null);
  const latest = useRef(now);
  useEffect(() => {
    latest.current = now;
  });

  const step = wait && jobStep(wait, now);
  useEffect(() => {
    if (!wait || !step || step === "wait") return;
    setWait(null);
    if (step === "open") latest.current.onOpen(wait.open);
    else latest.current.onEnd(step, wait);
  }, [wait, step]);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => {
      setWait(null);
      latest.current.onEnd("late", wait);
    }, CITED_WAIT_MS);
    return () => clearTimeout(timer);
  }, [wait]);

  const start = (open: Open, place: string | null) => {
    const { scope, online, holds, onFetch, onWait, onOpen, onEnd } =
      latest.current;
    const next = { open, scope, place };
    setWait(null);
    if (scope !== null && holds(open.id)) return onOpen(open);
    onFetch();
    if (!online) return onEnd("offline", next);
    if (scope === null) return onEnd("late", next);
    setWait(next);
    onWait();
  };
  return {
    ask: start,
    retry: (ended) => {
      const { scope, place, onEnd } = latest.current;
      if (ended.scope !== null && ended.scope !== scope) onEnd("access", ended);
      else start(ended.open, place);
    },
  };
}
