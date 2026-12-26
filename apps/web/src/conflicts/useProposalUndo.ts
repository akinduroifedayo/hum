import { UNDO_HOLD_MS } from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentProposalsApi } from "../agent-proposals-api.ts";
import {
  type ProposalUndo,
  SETTLE_MS,
  undoOutcome,
} from "../agent-proposals-model.ts";
import type { Hold } from "../conflicts-model.ts";
import {
  answerDecided,
  decidedHeld,
  decidedLeft,
  holdDecided,
} from "../review-undo.ts";

/**
 * The Undo of the proposal decision this browser just made (#572), as
 * `useDecisionUndo` runs the late entry one: 10 seconds, paused while
 * hover or focus holds it, each hold sent to Hum in order. When it closes
 * `onClosed` reads the record again; once Hum has made the decision final
 * `onFinished` runs, and a confirm Hum couldn't save says why (#1472).
 */
export function useProposalUndo({
  api,
  online,
  notify,
  onClosed,
  onFinished,
}: {
  api: Pick<AgentProposalsApi, "holdUndo" | "detail">;
  online: boolean;
  notify: (text: string) => void;
  onClosed: (id: string) => void;
  onFinished: (saved: boolean) => void;
}) {
  const [undo, setUndoState] = useState<ProposalUndo | null>(null);
  const [now, setNow] = useState(Date.now());
  const ref = useRef<ProposalUndo | null>(null);
  const toHum = useRef(Promise.resolve());
  const closed = useRef(onClosed);
  closed.current = onClosed;
  const finished = useRef(onFinished);
  finished.current = onFinished;
  const say = useRef(notify);
  say.current = notify;
  const settle = useRef(new Set<ReturnType<typeof setTimeout>>());

  const close = useCallback(
    (id: string) => {
      const timer = setTimeout(() => {
        settle.current.delete(timer);
        closed.current(id);
        void undoOutcome(api, id).then((line) => {
          finished.current(line === null);
          if (line) say.current(line);
        });
      }, SETTLE_MS);
      settle.current.add(timer);
    },
    [api],
  );

  const tellHum = useCallback(
    (u: ProposalUndo, hold: boolean) => {
      toHum.current = toHum.current.then(async () => {
        const answer = await api.holdUndo(u.id, hold);
        const current = ref.current;
        if (current?.id !== u.id) return;
        const next = answerDecided(current, answer, Date.now());
        ref.current = next;
        setUndoState(next);
        if (!next) close(u.id);
      });
    },
    [api, close],
  );
  const setUndo = useCallback(
    (next: ProposalUndo | null, ended = true) => {
      const was = ref.current;
      ref.current = next;
      setUndoState(next);
      if (!was || was.id === next?.id) return;
      if (decidedHeld(was)) tellHum(was, false);
      if (ended) close(was.id);
    },
    [tellHum, close],
  );
  const hold = (h: Hold, on: boolean) => {
    const was = ref.current;
    if (!was) return;
    const next = holdDecided(was, h, on, Date.now());
    setUndo(next);
    if (decidedHeld(next) !== decidedHeld(was))
      tellHum(next, decidedHeld(next));
  };
  const held = undo !== null && decidedHeld(undo);
  useEffect(() => {
    if (!held) return;
    const timer = setInterval(() => {
      const u = ref.current;
      if (u && decidedHeld(u)) tellHum(u, true);
    }, UNDO_HOLD_MS / 3);
    return () => clearInterval(timer);
  }, [held, tellHum]);
  useEffect(() => {
    if (!undo || undo.startedAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [undo]);
  useEffect(() => {
    if (undo && decidedLeft(undo, now) === 0) setUndo(null);
  }, [undo, now, setUndo]);
  // A hidden page can't keep renewing its hold, so it lets go.
  useEffect(() => {
    const onVisibility = () => {
      setNow(Date.now());
      const u = ref.current;
      if (document.visibilityState !== "hidden" || !u || !decidedHeld(u))
        return;
      const at = Date.now();
      const next = holdDecided(
        holdDecided(u, "hover", false, at),
        "focus",
        false,
        at,
      );
      setUndo(next);
      tellHum(next, false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [setUndo, tellHum]);
  useEffect(() => {
    const timers = settle.current;
    return () => {
      const u = ref.current;
      if (u && decidedHeld(u)) void api.holdUndo(u.id, false);
      for (const timer of timers) clearTimeout(timer);
    };
  }, [api]);

  return {
    /** The decision whose Undo shows now, or null. */
    undo: online && undo && decidedLeft(undo, now) > 0 ? undo : null,
    /** Shows a decision Hum just took, and asks Hum for its time. */
    start: (u: ProposalUndo) => {
      setUndo(u);
      tellHum(u, false);
    },
    hold,
    /** Takes the Undo away for an undo on its way; the caller sends it. */
    take: (): ProposalUndo | null => {
      const u = ref.current;
      if (!u) return null;
      const left = decidedLeft(u, Date.now()) > 0;
      setUndo(null, !left);
      return left ? u : null;
    },
  };
}
