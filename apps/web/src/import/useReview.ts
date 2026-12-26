import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { ImportApi } from "../import-api.ts";
import type { Draft } from "../import-model.ts";
import {
  type AskedDates,
  coversDates,
  datesToAsk,
  type ReviewSet,
  reviewedAs,
  reviewSet,
  type Verdicts,
} from "../import-review-model.ts";
import { type AskState, askAi, type ProposalGate } from "./ask-ai.ts";

interface Attempt {
  asked: AskedDates;
  turn: number;
  state: AskState;
  fresh?: boolean;
}

export type Review = ReturnType<typeof useReview>;

/**
 * Asks once which way round the dates are, after every column has an answer.
 * It keeps the reply beside the Admin's own choices and never changes a draft.
 */
export function useReview({
  gate,
  siteId,
  api,
  online,
  drafts,
  onLost,
}: {
  gate: ProposalGate | null;
  siteId: string;
  api: ImportApi;
  online: boolean;
  drafts: Draft[];
  onLost: (error: string) => void;
}) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [set, setSet] = useState<ReviewSet | null>(null);
  const [verdicts, setVerdicts] = useState<Verdicts>(new Map());
  const [misfit, setMisfit] = useState(false);

  // An import names one set, so once a proposal of it is answered the rest is by hand.
  const wanted = useMemo(
    () =>
      gate && !verdicts.size ? datesToAsk(drafts, crypto.randomUUID()) : null,
    [gate, drafts, verdicts],
  );
  const about =
    attempt && wanted && coversDates(attempt.asked, wanted) ? attempt : null;
  const known =
    misfit || about !== null || (set && wanted && coversDates(set, wanted));
  const waiting = attempt?.state.is === "waiting";
  useEffect(() => {
    if (wanted && !known)
      setAttempt({ asked: wanted, turn: 0, state: { is: "waiting" } });
    else if (waiting && !about) setAttempt(null);
  }, [wanted, known, waiting, about]);

  const asked = attempt?.asked ?? null;
  const turn = attempt?.turn ?? 0;
  const fresh = attempt?.fresh;
  const settle = useEffectEvent((state: AskState) =>
    setAttempt(asked && { asked, turn, state, fresh }),
  );
  const lose = useEffectEvent(onLost);
  useEffect(() => {
    if (!gate || !asked || !waiting || !online) return;
    const stop = new AbortController();
    const { request, uploads, columns } = asked;
    const ask = async () => {
      const done = await askAi({
        gate,
        siteId,
        asked,
        about: [uploads, columns.map(({ key }) => key)],
        fresh,
        key: "hum.import.asked-dates",
        signal: stop.signal,
        send: (id) => api.review(siteId, { id, ...request }, stop.signal),
        onLost: lose,
      });
      if (!done) return;
      if (done.answer)
        setSet(reviewSet(asked, done.answer.id, done.answer.read));
      settle(done.state);
    };
    // React's StrictMode mounts twice, and only the second may ask.
    const soon = setTimeout(() => void ask(), 0);
    return () => {
      clearTimeout(soon);
      stop.abort();
    };
    // `turn` asks again about the same thing.
  }, [gate, asked, turn, fresh, waiting, online, siteId, api]);

  const state: AskState | null = misfit
    ? { is: "misfit" }
    : (about?.state ?? null);
  const again = () => {
    if (!wanted) return;
    const same = about?.state.is === "down" && !about.state.fresh;
    setMisfit(false);
    setAttempt({
      asked: { ...wanted, id: same ? about.asked.id : crypto.randomUUID() },
      turn: turn + 1,
      state: { is: "waiting" },
      ...(!same && { fresh: true }),
    });
  };
  return {
    provider: gate?.disclosed.provider ?? "",
    set,
    state,
    verdicts,
    setVerdicts,
    /** What the preview and the import send. */
    reviewed: reviewedAs(set, verdicts, drafts),
    /** Proposals were shown, and the import refused to record what became of them. */
    unrecorded: misfit,
    /** Null when asking again isn't offered. */
    again:
      wanted && (state?.is === "down" || state?.is === "misfit") ? again : null,
    onMisfit: () => {
      setSet(null);
      setAttempt(null);
      setVerdicts(new Map());
      setMisfit(true);
    },
  };
}
