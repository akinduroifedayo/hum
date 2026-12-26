import { createHash } from "node:crypto";
import type { ImportKind } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import type { AiGateway, AiSendChecks } from "./ai.ts";
import {
  chooseFacts,
  type ImportAskJob,
  type ImportFact,
  type ImportReview,
  importAskCatalogue,
  importAskPacket,
  readImportAskReply,
  readImportQuestion,
  reviewFacts,
  summaryFacts,
  totalsOf,
} from "./import-ask-facts.ts";
import type { ImportsService } from "./imports.ts";

/** Shorter than the gateway's own limit, so Hum can tell a slow provider from one it can't reach. */
const REPLY_LIMIT_MS = 55_000;

type Refused = { error: "not_found" | "role_refused" };

type Unanswered =
  /** AI, Ask Hum or import matching is off at the site, or no provider is set up. */
  | { outcome: "ai_off" }
  /** The import, or the site's records behind it, changed while the AI answered. */
  | { outcome: "changed" }
  | {
      outcome: "try_again";
      why:
        | "unreachable"
        | "timed_out"
        | "cancelled"
        | "bad_status"
        /** Also a reply with anything but ids Hum sent, or without a required one. */
        | "unreadable_reply";
    }
  | Refused;

type Answered =
  /** The AI chose which facts, and their order. Hum counted and words them. */
  | {
      outcome: "answered";
      written_by: "ai";
      facts: ImportFact[];
      /** What else is above zero. The page says so, or the answer could mislead. */
      not_chosen: ImportFact[];
    }
  /** `show`: the nearest facts Hum has, with their links. Empty when it has none. */
  | { outcome: "unsupported"; show: ImportFact[] };

export type ImportAskAnswer =
  | Answered
  | Unanswered
  /** The review doesn't hold together. */
  | { error: "bad_request" };

export type ImportSummary =
  | Answered
  /** Its counts no longer describe what is in Hum. */
  | { outcome: "undone" }
  | Unanswered;

export interface ImportAskOn {
  pool: Pool;
  gateway: AiGateway;
  limitMs?: number;
}

interface Asker {
  person: string;
  site: string;
  signal?: AbortSignal;
}

/** Why this person may not import at the site, or null when they may. */
async function refusal(
  db: Pool | PoolClient,
  { person, site }: Asker,
): Promise<Refused | null> {
  const visible = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  if (!visible.rowCount) return { error: "not_found" };
  return mayDo(await rolesAt(db, person, site), "importRecords")
    ? null
    : { error: "role_refused" };
}

async function closed(
  { pool, gateway }: ImportAskOn,
  asker: Asker,
): Promise<Refused | { outcome: "ai_off" } | null> {
  const refused = await refusal(pool, asker);
  if (refused) return refused;
  for (const feature of ["ask_hum", "import_matching"] as const)
    if (!(await gateway.ready(asker.site, feature)))
      return { outcome: "ai_off" };
  return null;
}

const stampOf = (source: unknown) =>
  createHash("sha256").update(JSON.stringify(source)).digest("hex");

/**
 * Asks which facts to show. The gateway checks both switches and the person
 * once more as it sends. It holds the site's AI settings until the provider
 * answers, but not the person's roles, or an Admin couldn't remove someone
 * meanwhile. So a role lost just after that check can still see the request
 * go out, and the check afterwards drops the answer. It also drops one whose
 * source isn't `unchanged`.
 */
async function send(
  on: ImportAskOn,
  asker: Asker,
  {
    job,
    kind,
    facts,
  }: { job: ImportAskJob; kind: ImportKind | null; facts: ImportFact[] },
  unchanged: () => Promise<boolean>,
): Promise<Answered | Unanswered> {
  const { signal } = asker;
  const limit = AbortSignal.timeout(on.limitMs ?? REPLY_LIMIT_MS);
  /** Why the gateway's last check refused the person. */
  const refused: { why: Refused | null } = { why: null };
  const checks: AiSendChecks = {
    features: ["import_matching"],
    person: async (db) => {
      refused.why = await refusal(db, asker);
      return refused.why === null;
    },
  };
  const answer = await on.gateway.send(
    asker.site,
    "ask_hum",
    importAskPacket(job, kind),
    signal ? AbortSignal.any([signal, limit]) : limit,
    checks,
  );
  if (refused.why) return refused.why;
  const stopped = signal?.aborted
    ? "cancelled"
    : limit.aborted
      ? "timed_out"
      : null;
  const same = await unchanged();
  const lost = await closed(on, asker);
  if (lost) return lost;
  if (!same) return { outcome: "changed" };

  if (!answer.sent)
    switch (answer.reason) {
      case "site_missing":
      case "person_refused":
        return { error: "not_found" };
      case "site_off":
      case "feature_off":
      case "unavailable":
        return { outcome: "ai_off" };
      case "refused_field":
        throw new Error("the AI gateway refused an import's categories");
      case "unreachable":
        return { outcome: "try_again", why: stopped ?? "unreachable" };
    }
  if (answer.status < 200 || answer.status > 299)
    return { outcome: "try_again", why: "bad_status" };
  const ids = readImportAskReply(importAskCatalogue(job, kind), answer.body);
  if (!ids)
    return {
      outcome: "try_again",
      // The gateway gives no body when a reply breaks off part way.
      why: (answer.body === null && stopped) || "unreadable_reply",
    };
  return ids.length === 0
    ? { outcome: "unsupported", show: totalsOf(facts) }
    : { outcome: "answered", written_by: "ai", ...chooseFacts(facts, ids) };
}

/**
 * Answers a question about an import before it runs (Import rules 23 and 24).
 * It reads only. Hum works out what is asked and counts the facts itself. The
 * AI gets the same list of categories whatever the review holds, and chooses
 * from it. `read` gives the review as it is now, null once it is gone.
 */
export async function askAboutImport(
  on: ImportAskOn,
  {
    question,
    read,
    ...asker
  }: Asker & { question: string; read: () => Promise<ImportReview | null> },
): Promise<ImportAskAnswer> {
  const refused = await closed(on, asker);
  if (refused) return refused;
  const asked = readImportQuestion(question);
  if (!asked) return { outcome: "unsupported", show: [] };
  const review = await read();
  if (!review) return { outcome: "changed" };
  const stamp = stampOf(review);
  const found = reviewFacts(review, asked);
  if (found && "job" in found)
    return send(on, asker, found, async () => stampOf(await read()) === stamp);
  const lost = await closed(on, asker);
  if (lost) return lost;
  return found
    ? { outcome: "unsupported", show: found.show }
    : { error: "bad_request" };
}

/**
 * Sums up a finished import: what came in, what didn't and what needs a person
 * (Import rule 23). It saves nothing, and the report stands without it.
 */
export async function summariseImport(
  on: ImportAskOn & { imports: Pick<ImportsService, "report"> },
  { id, ...asker }: Asker & { id: string },
): Promise<ImportSummary> {
  const refused = await closed(on, asker);
  if (refused) return refused;
  const read = async () => {
    const report = await on.imports.report(asker.site, id);
    // A later import changes `undo_first` and nothing this import did.
    return report && { ...report, undo_first: null };
  };
  const report = await read();
  if (!report) return { error: "not_found" };
  if (report.undone) return { outcome: "undone" };
  const facts = summaryFacts(report);
  if (!facts) throw new Error("an import's counts don't add up");
  const stamp = stampOf(report);

  return send(
    on,
    asker,
    { job: "import_summary", kind: null, facts },
    async () => stampOf(await read()) === stamp,
  );
}
