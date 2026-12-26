import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import type { AiGateway } from "./ai.ts";
import {
  type ImportFact,
  type ImportReview,
  importAskPacket,
  readImportAskReply,
  readImportQuestion,
  reviewFacts,
  summaryFacts,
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
        /** Also a reply whose counts aren't Hum's, or that leaves out a required one. */
        | "unreadable_reply";
    }
  | Refused;

/** The facts the AI chose, in its order. Hum words them, and marks them as AI. */
type Answered = { outcome: "answered"; written_by: "ai"; facts: ImportFact[] };

export type ImportAskAnswer =
  | Answered
  /** `show`: the nearest facts Hum has, with their links. Empty when it has none. */
  | { outcome: "unsupported"; show: ImportFact[] }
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

async function closed(
  { pool, gateway }: ImportAskOn,
  { person, site }: Asker,
): Promise<Refused | { outcome: "ai_off" } | null> {
  const visible = await pool.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  if (!visible.rowCount) return { error: "not_found" };
  if (!mayDo(await rolesAt(pool, person, site), "importRecords"))
    return { error: "role_refused" };
  for (const feature of ["ask_hum", "import_matching"] as const)
    if (!(await gateway.ready(site, feature))) return { outcome: "ai_off" };
  return null;
}

const stampOf = (source: unknown) =>
  createHash("sha256").update(JSON.stringify(source)).digest("hex");

/**
 * Sends one packet, and drops the answer unless `read` still gives the same
 * source afterwards, then this person may still import here with AI on.
 */
async function send(
  on: ImportAskOn,
  asker: Asker,
  packet: ReturnType<typeof importAskPacket>,
  facts: readonly ImportFact[],
  unchanged: () => Promise<boolean>,
): Promise<ImportFact[] | Unanswered> {
  const { signal } = asker;
  const limit = AbortSignal.timeout(on.limitMs ?? REPLY_LIMIT_MS);
  const answer = await on.gateway.send(
    asker.site,
    "ask_hum",
    packet,
    signal ? AbortSignal.any([signal, limit]) : limit,
  );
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
        return { error: "not_found" };
      case "site_off":
      case "feature_off":
      case "unavailable":
        return { outcome: "ai_off" };
      case "refused_field":
        throw new Error(`the AI gateway refused ${answer.field}`);
      case "unreachable":
        return { outcome: "try_again", why: stopped ?? "unreachable" };
    }
  if (answer.status < 200 || answer.status > 299)
    return { outcome: "try_again", why: "bad_status" };
  return (
    readImportAskReply(facts, answer.body) ?? {
      outcome: "try_again",
      // The gateway gives no body when a reply breaks off part way.
      why: (answer.body === null && stopped) || "unreadable_reply",
    }
  );
}

/**
 * Answers a question about an import before it runs (Import rules 23 and 24).
 * It reads only. Hum works out what is asked and counts the facts itself, and
 * the AI gets neither the question nor a word of the files beyond #1486's
 * masked headings. `read` gives the review as it is now, null once it is gone.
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
  const lost = await closed(on, asker);
  if (lost) return lost;
  if (!found) return { error: "bad_request" };
  if ("show" in found) return { outcome: "unsupported", show: found.show };
  const { job, facts } = found;

  const cited = await send(
    on,
    asker,
    importAskPacket(job, facts),
    facts,
    async () => stampOf(await read()) === stamp,
  );
  if (!Array.isArray(cited)) return cited;
  return cited.length === 0
    ? { outcome: "unsupported", show: facts.slice(0, 1) }
    : { outcome: "answered", written_by: "ai", facts: cited };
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
  if (!facts) throw new Error(`the counts of import ${id} don't add up`);
  const stamp = stampOf(report);
  const lost = await closed(on, asker);
  if (lost) return lost;

  const cited = await send(
    on,
    asker,
    importAskPacket("import_summary", facts),
    facts,
    async () => stampOf(await read()) === stamp,
  );
  if (!Array.isArray(cited)) return cited;
  return cited.length === 0
    ? { outcome: "try_again", why: "unreadable_reply" }
    : { outcome: "answered", written_by: "ai", facts: cited };
}
