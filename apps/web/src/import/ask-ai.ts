import type { ImportFileProblem, ImportProposalOffer } from "@hum/session";
import type { AiApi } from "../ai-api.ts";
import type { Result } from "../api-call.ts";
import type { ProposalsCallError } from "../import-api.ts";
import { type AskedKey, askedId, askedStore } from "../import-proposals-id.ts";
import {
  type Disclosure,
  disclosureOf,
  matchingDown,
  type Sheets,
  sameDisclosure,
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

interface Read {
  why: string | null;
  offer: ImportProposalOffer;
}

function settled(outcome: Result<Read, ProposalsCallError>): AskState | "lost" {
  if (outcome.ok) {
    const { why, offer } = outcome.value;
    if (offer.try_again) return { is: "down", fresh: false };
    return why === null
      ? { is: "answered" }
      : why === "ai_off"
        ? { is: "off" }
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
}

/**
 * Asks once, and only while AI settings still say what this page showed before
 * the files were chosen. Null once `signal` has stopped it.
 */
export async function askAi<T extends Read>({
  gate,
  siteId,
  asked,
  about,
  fresh,
  key,
  signal,
  send,
  onLost,
}: {
  gate: ProposalGate;
  siteId: string;
  asked: { id: string };
  /** What the question is about, so asked again it gets the stored answer. */
  about: unknown;
  /** Asks again on purpose, so not with the id this tab remembers. */
  fresh: boolean | undefined;
  key: AskedKey;
  signal: AbortSignal;
  send: (id: string) => Promise<Result<T, ProposalsCallError>>;
  onLost: (error: string) => void;
}): Promise<{ state: AskState; answer?: { id: string; read: T } } | null> {
  const now = await gate.ai.settings(siteId);
  if (signal.aborted) return null;
  if (!now.ok) {
    const { error } = now.error;
    if (error !== "no_connection" && error !== "server_error") onLost(error);
    return { state: { is: "down", fresh: false } };
  }
  const words = disclosureOf(now.value);
  if (!words && matchingDown(now.value))
    return { state: { is: "down", fresh: false } };
  if (!sameDisclosure(gate.disclosed, words))
    return { state: { is: words ? "changed" : "off" } };
  const { provider, sends } = gate.disclosed;
  const store = askedStore();
  const idFor = (again: boolean | undefined) =>
    askedId(
      store,
      siteId,
      provider + sends,
      { id: asked.id, files: about },
      again,
      key,
    );
  let id = await idFor(fresh);
  if (signal.aborted) return null;
  let result = await send(id);
  // Someone else asked with the id this tab remembers.
  if (!result.ok && result.error.error === "id_taken" && id !== asked.id) {
    id = await idFor(true);
    if (signal.aborted) return null;
    result = await send(id);
  }
  if (signal.aborted) return null;
  const state = settled(result);
  if (state === "lost") {
    if (!result.ok) onLost(result.error.error);
    return { state: { is: "unprepared" } };
  }
  return result.ok && state.is === "answered"
    ? { state, answer: { id, read: result.value } }
    : { state };
}
