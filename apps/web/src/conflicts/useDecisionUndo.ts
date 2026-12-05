import { UNDO_HOLD_MS } from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type { InboxReceipt } from "../conflicts-api.ts";
import type { Hold } from "../conflicts-model.ts";
import {
  answerDecided,
  type Decided,
  decidedHeld,
  decidedLeft,
  holdDecided,
  undoDecisionChange,
} from "../review-undo.ts";
import type { Conflicts } from "./useConflicts.ts";

/**
 * The Undo of the late entry decision this browser just made (#77): it
 * runs 10 seconds, paused while hover or focus holds it, and every hold
 * and release goes to Hum in order, whose answer replaces what this page
 * counted. Hum writes nothing to the record until the time is over.
 */
export function useDecisionUndo({
  holdUndo,
  send,
  online,
}: Pick<Conflicts, "holdUndo" | "send"> & { online: boolean }) {
  const [decided, setDecidedState] = useState<Decided | null>(null);
  const [now, setNow] = useState(Date.now());
  const ref = useRef<Decided | null>(null);
  const toHum = useRef(Promise.resolve());
  const tellHum = useCallback(
    (d: Decided, hold: boolean) => {
      toHum.current = toHum.current.then(async () => {
        const answer = await holdUndo(d.entryId, d.changeId, hold);
        const current = ref.current;
        if (current?.changeId !== d.changeId) return;
        const next = answerDecided(current, answer, Date.now());
        ref.current = next;
        setDecidedState(next);
      });
    },
    [holdUndo],
  );
  const setDecided = useCallback(
    (next: Decided | null) => {
      const was = ref.current;
      ref.current = next;
      setDecidedState(next);
      if (was && was.changeId !== next?.changeId && decidedHeld(was))
        tellHum(was, false);
    },
    [tellHum],
  );
  const hold = (h: Hold, on: boolean) => {
    const was = ref.current;
    if (!was) return;
    const next = holdDecided(was, h, on, Date.now());
    setDecided(next);
    if (decidedHeld(next) !== decidedHeld(was))
      tellHum(next, decidedHeld(next));
  };
  const held = decided !== null && decidedHeld(decided);
  useEffect(() => {
    if (!held) return;
    const timer = setInterval(() => {
      const d = ref.current;
      if (d && decidedHeld(d)) tellHum(d, true);
    }, UNDO_HOLD_MS / 3);
    return () => clearInterval(timer);
  }, [held, tellHum]);
  useEffect(() => {
    if (!decided || decided.startedAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [decided]);
  useEffect(() => {
    if (decided && decidedLeft(decided, now) === 0) setDecided(null);
  }, [decided, now, setDecided]);
  // A hidden page can't keep renewing its hold, so it lets go.
  useEffect(() => {
    const onVisibility = () => {
      setNow(Date.now());
      const d = ref.current;
      if (document.visibilityState !== "hidden" || !d || !decidedHeld(d))
        return;
      const at = Date.now();
      const next = holdDecided(
        holdDecided(d, "hover", false, at),
        "focus",
        false,
        at,
      );
      setDecided(next);
      tellHum(next, false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [setDecided, tellHum]);
  useEffect(
    () => () => {
      const d = ref.current;
      if (d && decidedHeld(d)) void holdUndo(d.entryId, d.changeId, false);
    },
    [holdUndo],
  );

  return {
    /** The decision whose Undo shows now, or null. */
    decided:
      online && decided && decidedLeft(decided, now) > 0 ? decided : null,
    /** Shows a decision Hum just took, and asks Hum for its time. */
    start: (d: Decided) => {
      setDecided(d);
      tellHum(d, false);
    },
    hold,
    /** Sends the undo; null with no connection or once the time is up. */
    undo: async (): Promise<InboxReceipt | null> => {
      const d = ref.current;
      if (!d) return null;
      setDecided(null);
      if (decidedLeft(d, Date.now()) === 0) return null;
      return send(undoDecisionChange(d));
    },
  };
}
