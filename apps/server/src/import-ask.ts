import { createHash } from "node:crypto";
import {
  type ImportAskError,
  type ImportAskRead,
  type ImportAskRequest,
  type ImportFact,
  type ImportKind,
  MAX_IMPORT_BYTES,
} from "@hum/session";
import type { Pool } from "pg";
import { type AiGateway, stillUsable } from "./ai.ts";
import { importRefusal } from "./import-ai.ts";
import type { ImportAiUpload } from "./import-ai-sources.ts";
import {
  chooseFacts,
  type ImportAskJob,
  type ImportReview,
  importAskCatalogue,
  importAskPacket,
  readImportAskReply,
  readImportQuestion,
  reviewFacts,
  summaryFacts,
  totalsOf,
} from "./import-ask-facts.ts";
import { readUpload } from "./import-sources.ts";
import type { ImportsService } from "./imports.ts";

/** Shorter than the gateway's own limit, so Hum can tell a slow provider from one it can't reach. */
const REPLY_LIMIT_MS = 55_000;
const DISCLOSURE = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ImportAskAnswer = ImportAskRead | ImportAskError;

export interface ImportAskOn {
  pool: Pool;
  gateway: AiGateway;
  limitMs?: number;
}

interface Asker {
  person: string;
  site: string;
  /** The AI settings' `import_disclosure` this person was shown. */
  disclosure: string;
  signal?: AbortSignal;
  sessionId?: string;
}

async function closed(
  { pool, gateway }: ImportAskOn,
  asker: Asker,
): Promise<ImportAskError | { outcome: "ai_off" } | null> {
  const refused = await importRefusal(pool, asker.person, asker.site);
  if (refused) return refused;
  for (const feature of ["ask_hum", "import_matching"] as const)
    if (!(await gateway.ready(asker.site, feature)))
      return { outcome: "ai_off" };
  return null;
}

const stampOf = (source: unknown) =>
  createHash("sha256").update(JSON.stringify(source)).digest("hex");

/**
 * Asks which facts to show. As the request goes out, the gateway checks both
 * switches, the person's right to import and what they were shown once more.
 * It holds the site's AI settings until the provider answers. It holds the
 * person's roles only until the request has started, so an Admin can still
 * remove them meanwhile. The check afterwards then drops the answer, as it
 * drops one whose source isn't `unchanged`.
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
): Promise<ImportAskAnswer> {
  const { signal } = asker;
  const limit = AbortSignal.timeout(on.limitMs ?? REPLY_LIMIT_MS);
  const asked = await on.gateway.send(
    asker.site,
    "ask_hum",
    importAskPacket(job, kind),
    signal ? AbortSignal.any([signal, limit]) : limit,
    asker.person,
    asker.disclosure,
    ["import_matching"],
    asker.sessionId,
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
  const answer = await stillUsable(asked);

  if (!answer.sent)
    switch (answer.reason) {
      case "site_missing":
        return { error: "not_found" };
      case "not_allowed":
        return { error: "role_refused" };
      case "site_off":
      case "feature_off":
      case "unavailable":
        return { outcome: "ai_off" };
      case "changed":
        return { outcome: "not_disclosed" };
      case "refused_field":
        throw new Error("the AI gateway refused an import's categories");
      case "unreachable":
        return { outcome: "try_again", why: stopped ?? "unreachable" };
      case "withheld":
        return { outcome: "try_again", why: "unreadable_reply" };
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
): Promise<ImportAskAnswer> {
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

interface Asked extends Omit<ImportAskRequest, "open"> {
  /** Checked against the files, once they are read. */
  open: ImportReview["open"];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

/** The request, with its shape checked and none of its files read. */
function readAsked(body: unknown): Asked | null {
  if (
    !isObject(body) ||
    !hasOnly(body, ["question", "disclosure", "files", "open", "plan"])
  )
    return null;
  const { question, disclosure, files, open, plan } = body;
  if (
    typeof question !== "string" ||
    typeof disclosure !== "string" ||
    !DISCLOSURE.test(disclosure) ||
    !Array.isArray(files) ||
    files.length === 0 ||
    !Array.isArray(open)
  )
    return null;
  const sheetsFit = files.every(
    (file) =>
      isObject(file) &&
      hasOnly(file, ["file_name", "file", "sources"]) &&
      Array.isArray(file.sources) &&
      file.sources.every(
        (source) =>
          isObject(source) &&
          hasOnly(source, ["sheet", "header_row", "by_hand"]) &&
          (source.sheet === null || typeof source.sheet === "string") &&
          (source.header_row === null ||
            typeof source.header_row === "number") &&
          (source.by_hand === undefined || typeof source.by_hand === "boolean"),
      ) &&
      new Set(file.sources.map(({ sheet }) => sheet)).size ===
        file.sources.length,
  );
  const planFits =
    plan === null ||
    (isObject(plan) &&
      hasOnly(plan, ["digest", "sources", "attachments"]) &&
      typeof plan.digest === "string" &&
      Array.isArray(plan.sources) &&
      plan.sources.length === files.length);
  return sheetsFit && planFits
    ? ({ question, disclosure, files, open, plan } as Asked)
    : null;
}

/** The files as Hum reads them. A sheet the request doesn't name is left out. */
async function readUploads(
  files: Asked["files"],
): Promise<ImportAiUpload[] | null> {
  const uploads: ImportAiUpload[] = [];
  let remaining = MAX_IMPORT_BYTES;
  for (const { sources: named, ...file } of files) {
    const read = await readUpload(file, remaining);
    if (
      "error" in read ||
      !named.every(({ sheet }) => read.sources.some((s) => s.sheet === sheet))
    )
      return null;
    remaining -= read.bytes.length;
    uploads.push({
      sources: read.sources,
      choices: read.sources.map(({ sheet }) => {
        const asked = named.find((source) => source.sheet === sheet);
        return asked
          ? { header_row: asked.header_row, by_hand: asked.by_hand === true }
          : { header_row: null, left_out: true };
      }),
    });
  }
  return uploads;
}

export interface ImportAskService {
  /** Answers a question about files not imported yet. Saves nothing. */
  ask(
    person: string,
    site: string,
    body: unknown,
    signal?: AbortSignal,
    sessionId?: string,
  ): Promise<ImportAskAnswer>;
  /** Sums up an import that ran. Saves nothing. */
  summarise(
    person: string,
    site: string,
    id: string,
    body: unknown,
    signal?: AbortSignal,
    sessionId?: string,
  ): Promise<ImportAskAnswer>;
}

/**
 * Ask Hum on an import, for its routes. One call asks the AI at most once and
 * never again by itself, so a lost answer costs no second request.
 */
export function createImportAsk({
  pool,
  gateway,
  imports,
  limitMs,
}: Omit<ImportAskOn, "gateway"> & {
  /** Null when this Hum has no AI. */
  gateway: AiGateway | null;
  imports: Pick<ImportsService, "preview" | "report">;
}): ImportAskService {
  const off = async (person: string, site: string): Promise<ImportAskAnswer> =>
    (await importRefusal(pool, person, site)) ?? { outcome: "ai_off" };
  return {
    async ask(person, site, body, signal, sessionId) {
      if (!gateway) return off(person, site);
      const asked = readAsked(body);
      if (!asked) return { error: "bad_request" };
      const { question, disclosure, files, open, plan } = asked;
      let uploads: ImportAiUpload[] | null = null;
      const read = async (): Promise<ImportReview | null> => {
        // The bytes are the request's own, so only the site can change meanwhile.
        uploads ??= await readUploads(files);
        if (!uploads) throw new Unreadable();
        if (!plan) return { uploads, open, preview: null };
        const preview = await imports.preview(person, site, {
          files: files.map(({ file_name, file }, at) => ({
            file_name,
            file,
            sources: plan.sources[at],
          })),
          ...(plan.attachments && { attachments: plan.attachments }),
        });
        // Only an answer about the preview the person is looking at helps.
        return "error" in preview || preview.digest !== plan.digest
          ? null
          : { uploads, open, preview };
      };
      try {
        return await askAboutImport(
          { pool, gateway, ...(limitMs && { limitMs }) },
          {
            person,
            site,
            disclosure,
            question,
            read,
            ...(signal && { signal }),
            ...(sessionId && { sessionId }),
          },
        );
      } catch (error) {
        if (error instanceof Unreadable) return { error: "bad_request" };
        throw error;
      }
    },

    async summarise(person, site, id, body, signal, sessionId) {
      if (!gateway) return off(person, site);
      if (
        !UUID.test(id) ||
        !isObject(body) ||
        !hasOnly(body, ["disclosure"]) ||
        typeof body.disclosure !== "string" ||
        !DISCLOSURE.test(body.disclosure)
      )
        return { error: "bad_request" };
      return summariseImport(
        { pool, gateway, imports, ...(limitMs && { limitMs }) },
        {
          person,
          site,
          id,
          disclosure: body.disclosure,
          ...(signal && { signal }),
          ...(sessionId && { sessionId }),
        },
      );
    },
  };
}

/** Thrown when a file asked about can't be read. The page never asks about one. */
class Unreadable extends Error {}
