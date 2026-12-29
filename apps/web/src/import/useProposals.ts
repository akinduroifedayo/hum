import type { ImportFileProblem } from "@hum/session";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { AiApi } from "../ai-api.ts";
import type { ImportApi } from "../import-api.ts";
import type { Draft } from "../import-model.ts";
import { askedId, askedStore, keptId } from "../import-proposals-id.ts";
import {
  type Asked,
  askOf,
  covers,
  type Disclosure,
  disclosureOf,
  fitsImport,
  matchingDown,
  openProposals,
  type ProposalSet,
  type Rejected,
  type Sheets,
  sameAsk,
  sameDisclosure,
  stoppedInHum,
} from "../import-proposals-model.ts";

/** What lets this page ask: the words it showed before the files were chosen. */
export interface ProposalGate {
  disclosed: Disclosure;
  sheets: Sheets;
  ai: Pick<AiApi, "settings">;
}

/** What became of the last request. */
export type AskState =
  | { is: "waiting" }
  | { is: "answered" }
  /** Asked again, it keeps its id unless `fresh`. */
  | { is: "down"; fresh: boolean }
  /** The import refused the set. */
  | { is: "misfit" }
  | { is: "file"; problem: ImportFileProblem }
  | { is: "off" | "changed" | "nothing" | "unprepared" | "saved" };

interface Attempt {
  asked: Asked;
  turn: number;
  state: AskState;
  /** Asks again on purpose, so not with the id this tab remembers. */
  fresh?: boolean;
  /** This page's requests may have reached the AI, so it can't say nothing was sent. */
  mayHaveGone?: boolean;
}

export interface Proposals {
  provider: string;
  /** What the page said it sends. */
  sends: string;
  open: { sheets: number; columns: number; further: number };
  set: ProposalSet | null;
  state: AskState | null;
  mayHaveGone: boolean;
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

const settled = (
  outcome: Awaited<ReturnType<ImportApi["propose"]>>,
): AskState | "lost" => {
  if (outcome.ok) {
    const { why, offer } = outcome.value;
    if (offer.try_again) return { is: "down", fresh: false };
    return why === null
      ? { is: "answered" }
      : why === "ai_off"
        ? { is: "off" }
        : why === "changed"
          ? { is: "changed" }
          : why === "nothing_to_send"
            ? { is: "nothing" }
            : { is: "unprepared" };
  }
  const { error } = outcome;
  if (error.error === "no_connection" || error.error === "server_error")
    return { is: "down", fresh: false };
  if (error.error === "file") return { is: "file", problem: error };
  if (!("offer" in error) || !error.offer) return "lost";
  if (error.offer.try_again)
    return { is: "down", fresh: error.error === "id_taken" };
  if (error.error === "matches_taken") return { is: "saved" };
  return error.offer.by_hand ? { is: "unprepared" } : "lost";
};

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
  const showing = open.sheets + open.columns + open.further > 0;
  useEffect(() => {
    if (showing) setShown(true);
  }, [showing]);

  const asked = attempt?.asked ?? null;
  const turn = attempt?.turn ?? 0;
  const fresh = attempt?.fresh;
  /** The requests that left this page and may have reached the AI, with the turn each last left on. */
  const gone = useRef(new Map<string, number>());
  const settle = useEffectEvent((state: AskState, before = false) =>
    setAttempt(
      asked && {
        asked,
        turn,
        state,
        fresh,
        mayHaveGone: before || gone.current.size > 0,
      },
    ),
  );
  const lose = useEffectEvent(onLost);
  useEffect(() => {
    if (!gate || !asked || !waiting || !online) return;
    const stop = new AbortController();
    const ask = async () => {
      // This turn's request left already and was dropped, as when the
      // connection went. Only the person sends it again.
      if (gone.current.get(asked.id) === turn)
        return settle({ is: "down", fresh: false });
      const now = await gate.ai.settings(siteId);
      if (stop.signal.aborted) return;
      if (!now.ok) {
        const { error } = now.error;
        if (error !== "no_connection" && error !== "server_error") lose(error);
        return settle({ is: "down", fresh: false });
      }
      const { files } = asked;
      const { id: disclosure, provider, sends } = gate.disclosed;
      const told = disclosure + provider + sends;
      const store = askedStore();
      const before =
        gone.current.has(asked.id) ||
        (!fresh && (await keptId(store, siteId, told, files)) !== null);
      if (stop.signal.aborted) return;
      const words = disclosureOf(now.value);
      const down = !words && matchingDown(now.value) !== null;
      const same = sameDisclosure(gate.disclosed, words);
      if (!same && !down && !words) return settle({ is: "off" }, before);
      if (!same && !before)
        return settle(down ? { is: "down", fresh: false } : { is: "changed" });
      const propose = (id: string) => {
        gone.current.set(asked.id, turn);
        return api.propose(siteId, { id, disclosure, files }, stop.signal);
      };
      // An earlier try may have an answer in Hum, whatever the settings say
      // now. It keeps the disclosure the person was shown, so the server
      // sends it nowhere else.
      let id = await askedId(store, siteId, told, asked, fresh);
      if (stop.signal.aborted) return;
      let result = await propose(id);
      if (!result.ok && result.error.error === "id_taken") {
        if (!same) return settle({ is: "changed" }, before);
        // Someone else asked with the id this tab remembers.
        if (id !== asked.id) {
          id = await askedId(store, siteId, told, asked, true);
          if (stop.signal.aborted) return;
          result = await propose(id);
        }
      }
      if (stop.signal.aborted) return;
      if (!before && stoppedInHum(result)) gone.current.delete(asked.id);
      const state = settled(result);
      if (state === "lost") {
        if (!result.ok) lose(result.error.error);
        return settle({ is: "unprepared" });
      }
      if (result.ok && state.is === "answered")
        setSet({ asked: { ...asked, id }, read: result.value });
      settle(state, before);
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
    mayHaveGone: about?.mayHaveGone ?? false,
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
