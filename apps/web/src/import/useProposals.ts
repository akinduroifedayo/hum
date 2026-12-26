import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { ImportApi } from "../import-api.ts";
import type { Draft } from "../import-model.ts";
import {
  type Asked,
  askOf,
  covers,
  fitsImport,
  openProposals,
  type ProposalSet,
  type Rejected,
  sameAsk,
} from "../import-proposals-model.ts";
import { type AskState, askAi, type ProposalGate } from "./ask-ai.ts";

interface Attempt {
  asked: Asked;
  turn: number;
  state: AskState;
  /** Asks again on purpose, so not with the id this tab remembers. */
  fresh?: boolean;
}

export interface Proposals {
  provider: string;
  /** What the page said it sends. */
  sends: string;
  open: { sheets: number; columns: number };
  set: ProposalSet | null;
  state: AskState | null;
  rejected: Rejected;
  setRejected: (rejected: Rejected) => void;
  /** What the import sends, so the audit trail can say what became of each proposal. */
  recordAs: string | null;
  /** Proposals were shown, and no set fits these files to record them by. */
  unrecorded: boolean;
  /** Null when asking again isn't offered. */
  again: (() => void) | null;
  onMisfit: () => void;
}

/**
 * Asks once for one set of files and header rows, and keeps the answer beside
 * the Admin's own choices. It never changes a draft.
 */
export function useProposals({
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
  drafts: readonly Draft[];
  onLost: (error: string) => void;
}): Proposals {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [set, setSet] = useState<ProposalSet | null>(null);
  const [rejected, setRejected] = useState<Rejected>(new Set());
  const [misfit, setMisfit] = useState(false);
  const [shown, setShown] = useState(false);

  const wanted = useMemo(
    () => gate && askOf(drafts, gate.sheets, crypto.randomUUID()),
    [gate, drafts],
  );
  const about = attempt && covers(attempt.asked, drafts) ? attempt : null;
  // Fewer files may get past what was refused about all of them.
  const changedFiles =
    about?.state.is === "file" && !!wanted && !sameAsk(about.asked, wanted);
  const known =
    misfit ||
    (set !== null && covers(set.asked, drafts)) ||
    (about !== null && !changedFiles);
  const waiting = attempt?.state.is === "waiting";
  useEffect(() => {
    if (wanted && !known)
      setAttempt({ asked: wanted, turn: 0, state: { is: "waiting" } });
    else if (waiting && !about) setAttempt(null);
  }, [wanted, known, waiting, about]);

  const open = openProposals(set, drafts, rejected);
  const showing = open.sheets + open.columns > 0;
  useEffect(() => {
    if (showing) setShown(true);
  }, [showing]);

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
    const { files } = asked;
    const ask = async () => {
      const done = await askAi({
        gate,
        siteId,
        asked,
        about: files,
        fresh,
        key: "hum.import.asked",
        signal: stop.signal,
        send: (id) => api.propose(siteId, { id, files }, stop.signal),
        onLost: lose,
      });
      if (!done) return;
      if (done.answer) {
        const { id, read } = done.answer;
        setSet({ asked: { ...asked, id }, read });
      }
      settle(done.state);
    };
    // React's StrictMode mounts twice, and only the second may ask.
    const soon = setTimeout(() => void ask(), 0);
    return () => {
      clearTimeout(soon);
      stop.abort();
    };
  }, [gate, asked, turn, fresh, waiting, online, siteId, api]);

  const state: AskState | null = misfit
    ? { is: "misfit" }
    : (about?.state ?? null);
  const again = () => {
    if (!wanted) return;
    setMisfit(false);
    setAttempt(
      about?.state.is === "down" &&
        !about.state.fresh &&
        sameAsk(about.asked, wanted)
        ? { asked: about.asked, turn: turn + 1, state: { is: "waiting" } }
        : {
            asked: { ...wanted, id: crypto.randomUUID() },
            turn: 0,
            state: { is: "waiting" },
            fresh: true,
          },
    );
  };
  const recordAs =
    shown && set && fitsImport(set.asked, drafts) ? set.asked.id : null;
  return {
    provider: gate?.disclosed.provider ?? "",
    sends: gate?.disclosed.sends ?? "",
    set,
    open,
    state,
    rejected,
    setRejected,
    recordAs,
    unrecorded: shown && !recordAs,
    again:
      wanted && (state?.is === "down" || state?.is === "misfit") ? again : null,
    onMisfit: () => {
      setSet(null);
      setMisfit(true);
    },
  };
}
