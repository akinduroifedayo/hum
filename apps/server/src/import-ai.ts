import type { ImportSystemHint } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import type { AiReceipt, AiReceiptGateway } from "./ai.ts";
import {
  type ConfirmedKinds,
  fitsConfirmedKinds,
  type ImportAiDecision,
  type ImportAiFile,
  type ImportAiInput,
  type ImportAiParents,
  type ImportAiType,
  type ImportAiValue,
  type ImportAiVocabulary,
  importAiInput,
  type RefusedImportAiProposal,
  readImportAiReply,
} from "./import-ai-input.ts";

/** Shorter than the gateway's own limit, so Hum can tell a slow provider from one it can't reach. */
const REPLY_LIMIT_MS = 55_000;
/** The most one request sends. Past either, nothing goes and the import goes on by hand. */
const MAX_SENT_COLUMNS = 300;
const MAX_SENT_BYTES = 256 * 1024;

export type ImportMatches =
  | {
      outcome: "proposals";
      /** Every sheet and column sent, once each. */
      decisions: ImportAiDecision[];
      /** Columns kept from the AI. A person maps them. */
      manual: ImportAiInput["manual"];
      /** The system each file looks like it came from and why, by its id, where the AI could tell. */
      systems: Record<string, ImportSystemHint>;
      /** What listed values mean, which names are of which asset type, and what shows parents. */
      values: ImportAiValue[];
      types: ImportAiType[];
      parents: ImportAiParents[];
      refused: RefusedImportAiProposal[];
      receipt: AiReceipt;
    }
  /** This call sent nothing, and trying again won't change that. */
  | {
      outcome: "by_hand";
      why: "ai_off" | "changed" | "nothing_to_send" | "too_large" | "malformed";
    }
  /** No usable answer. The person tries again or goes on by hand. */
  | {
      outcome: "try_again";
      why:
        | "unavailable"
        | "unreachable"
        | "timed_out"
        | "cancelled"
        | "bad_status"
        | "unreadable_reply";
    }
  /** `bad_request`: `confirmed` names a sheet or kind that isn't there. */
  | { error: "not_found" | "role_refused" | "bad_request" };

/** Why this person can't import at the site now, or null when they can. */
export async function importRefusal(
  pool: Pool | PoolClient,
  person: string,
  site: string,
): Promise<{ error: "not_found" | "role_refused" } | null> {
  const visible = await pool.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  if (!visible.rowCount) return { error: "not_found" };
  const held = await rolesAt(pool, person, site);
  return mayDo(held, "importRecords") ? null : { error: "role_refused" };
}

/**
 * Asks the site's AI which kinds of record each sheet holds and which field
 * each column fills (Import rule 23). It saves nothing and assigns nothing: a
 * person decides each one. README's "Connect AI" documents the protocol.
 */
export async function proposeImportMatches(
  {
    pool,
    gateway,
    limitMs = REPLY_LIMIT_MS,
  }: { pool: Pool; gateway: AiReceiptGateway; limitMs?: number },
  {
    person,
    site,
    disclosure,
    files,
    vocabulary,
    confirmed = {},
    signal,
  }: {
    person: string;
    site: string;
    /** The AI settings' `import_disclosure` this person was shown. */
    disclosure: string;
    files: readonly ImportAiFile[];
    vocabulary: ImportAiVocabulary;
    confirmed?: ConfirmedKinds;
    signal?: AbortSignal;
  },
): Promise<ImportMatches> {
  const refused = await importRefusal(pool, person, site);
  if (refused) return refused;
  const input = importAiInput(files, vocabulary, confirmed);
  if (!input) return { outcome: "by_hand", why: "malformed" };
  if (!fitsConfirmedKinds(files, vocabulary, confirmed))
    return { error: "bad_request" };
  if (input.columns.length === 0 || input.data.kinds.length === 0)
    return { outcome: "by_hand", why: "nothing_to_send" };
  if (
    input.columns.length > MAX_SENT_COLUMNS ||
    Buffer.byteLength(JSON.stringify(input.data)) > MAX_SENT_BYTES
  )
    return { outcome: "by_hand", why: "too_large" };

  const limit = AbortSignal.timeout(limitMs);
  const answer = await gateway.send(
    site,
    "import_matching",
    input.data,
    signal ? AbortSignal.any([signal, limit]) : limit,
    person,
    disclosure,
  );
  const stopped = signal?.aborted
    ? "cancelled"
    : limit.aborted
      ? "timed_out"
      : null;
  const lost = await importRefusal(pool, person, site);
  if (lost) return lost;

  if (!answer.sent)
    switch (answer.reason) {
      case "site_missing":
        return { error: "not_found" };
      case "not_allowed":
        return { error: "role_refused" };
      case "site_off":
      case "feature_off":
        return { outcome: "by_hand", why: "ai_off" };
      case "changed":
        return { outcome: "by_hand", why: "changed" };
      case "refused_field":
        return { outcome: "by_hand", why: "malformed" };
      case "unavailable":
        return { outcome: "try_again", why: "unavailable" };
      case "unreachable":
        return { outcome: "try_again", why: stopped ?? "unreachable" };
      // `unavailable` and `changed` say that nothing was sent.
      case "withheld":
        return { outcome: "try_again", why: "unreadable_reply" };
    }
  if (answer.status < 200 || answer.status > 299)
    return { outcome: "try_again", why: "bad_status" };
  const read = readImportAiReply(input, answer.body, confirmed);
  if (!read)
    // The gateway gives no body when a reply breaks off part way.
    return {
      outcome: "try_again",
      why: (answer.body === null && stopped) || "unreadable_reply",
    };
  return {
    outcome: "proposals",
    ...read,
    manual: input.manual,
    receipt: answer.receipt,
  };
}
