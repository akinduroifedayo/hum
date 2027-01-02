import { createHash } from "node:crypto";
import { t } from "@hum/i18n/server";
import {
  type ApprovalBrief,
  type ApprovalBriefLine,
  type ApprovalItem,
  type ApprovalPastWork,
  estimatedCostText,
  readsAsSafety,
} from "@hum/session";
import type { Pool } from "pg";
import { mayDo, rolesAt } from "./access.ts";
import { type AiGateway, aiPeriod } from "./ai.ts";
import { readPastWork } from "./approval-past-work.ts";
import { readSnapshot } from "./backlog.ts";
import { duration } from "./similar-fixes-summary.ts";
import { approvalItem, approvalSite } from "./work-order-approval-queue.ts";

const FEATURE = "approver_brief";
/** Past the reader's three seconds, so a slow answer is there the next time. */
const WAIT_MS = 10_000;
/** Each request holds a database connection until the AI answers. */
const MAX_WRITING = 2;
const MAX_KEPT = 500;
/** Text past these isn't brief, and one cut short could say something else. */
const MAX_SENTENCE = 300;
const MAX_REASON = 600;
const MAX_SENTENCES = 40;
const MAX_WHY = 2;

type Refused = { error: "not_found" | "role_refused" };

const OFF = { ai_on: false, ready: false, brief: null } as const;
const NOTHING = { ai_on: true, ready: false, brief: null } as const;
const UNWRITTEN = { ai_on: true, ready: true, brief: null } as const;

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
const sentencesOf = (text: string) =>
  text
    .split("\n")
    .flatMap((line) => [...segmenter.segment(line)])
    .map(({ segment }) => segment.trim())
    .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));

// Only disclose a task verb and fault terms, never the subject, an
// identifier, a quantity or arbitrary prose. Empty strings preserve indices.
// Keep free-form descriptions indivisible: a pick must not pull advice or
// an instruction out of context.
const faultTerm =
  /^(?:broken|cracked|damaged|leaking|loose|noisy|worn|low|high|hot|stuck|blocked|slow|drips|fails|failed|jams|jammed|leaks|leaked|overheats|overheated|slips|stalls|stopped|stops|trips|vibrates|weeps|pressure|load|startup|operation|production|noise|vibration|temperature)$/;
const contextWord =
  /^(?:a|an|the|it|is|was|has|been|at|on|under|during|in|from|of|to|when|and|with|belt|bearing|chain|conveyor|fan|filter|gearbox|line|machine|motor|pipe|press|pump|seal|shaft|valve|shift|full|oil|water|repeatedly|twice|today|yesterday|last|week|parts|are|shelf)$/;

function providerTerms(sentence: string): string | null {
  if (!/^[a-zA-Z][a-z ]*[.]?$/.test(sentence)) return null;
  const words = sentence.toLowerCase().replace(/[.]$/, "").split(/ +/);
  if (!words.every((word) => faultTerm.test(word) || contextWord.test(word)))
    return null;
  return words.filter((word) => faultTerm.test(word)).join(" ");
}

// A disclosure term says nothing about grammar: "press" and "pump" can
// also give orders. Only separate complete reports of a fault or its impact.
// A stock note can accompany them, but is never a reason to pick.
const faultReport =
  /^(?:the (?:belt|bearing|chain|conveyor|fan|filter|gearbox|line|machine|motor|pipe|press|pump|seal|shaft|valve)|it) (?:drips|fails|failed|jams|leaks|leaked|overheats|overheated|slips|stalls|stops|trips|vibrates|weeps|stopped the line)(?: at full pressure| under load| during operation| on startup)?(?: repeatedly| twice)?(?: today| yesterday| last week)?[.]?$/i;
const stockNote = /^parts are on the shelf[.]?$/i;

function ownWords({ work_order, facts }: ApprovalItem) {
  const { title, title_by } = work_order;
  const why = facts.description?.trim() ?? "";
  const reasons = sentencesOf(why);
  const sentences = [title, ...reasons];
  if (
    why.length > MAX_REASON ||
    sentences.length > MAX_SENTENCES ||
    sentences.some((sentence) => sentence.length > MAX_SENTENCE) ||
    readsAsSafety(title) ||
    readsAsSafety(why)
  )
    return null;
  const by = facts.description_by;
  const lines: ApprovalBriefLine[] = [
    { text: title, source: "title", ...(title_by && { by: title_by }) },
  ];
  if (reasons.length)
    lines.push({ text: why, source: "description", ...(by && { by }) });
  const terms = reasons.map(providerTerms);
  const disclosable = !terms.includes(null);
  const selectable =
    disclosable &&
    // Segmentation discards standalone marks, including warning symbols.
    reasons.join(" ") === why.replace(/\s+/g, " ") &&
    reasons.every((text) => faultReport.test(text) || stockNote.test(text));
  const action = /^(check|inspect|repair|replace|service|test) /i.exec(title);
  return {
    lines,
    observations: reasons.map((reason, i) =>
      selectable && terms[i] ? reason : null,
    ),
    sentences: [
      action?.[1]?.toLowerCase() ?? "",
      ...terms.map((term) => (disclosable ? (term ?? "") : "")),
    ],
  };
}

/** `40 min to 3 h 20 min`, or the one value when they are the same. */
function range(values: readonly number[], text: (value: number) => string) {
  if (values.length === 0) return null;
  const least = text(Math.min(...values));
  const most = text(Math.max(...values));
  return least === most
    ? least
    : t("server.approvalBrief.range", { least, most });
}

/** What the similar work took and cost, from the same figures the list shows. */
function pastLine({
  currency,
  excludes_labour,
  fixes,
}: ApprovalPastWork): string | null {
  const time = range(
    fixes.map((fix) => Math.floor(fix.worked_ms / 60_000)).filter((m) => m > 0),
    duration,
  );
  const amount = range(
    fixes.flatMap(({ cost }) => (cost === null ? [] : [Number(cost)])),
    (value) => estimatedCostText(currency, value),
  );
  const cost =
    amount &&
    (excludes_labour
      ? t("server.approvalBrief.inParts", { amount })
      : t("server.approvalBrief.inAll", { amount }));
  if (time && cost)
    return t("server.approvalBrief.tookAndCost", { time, cost });
  if (time) return t("server.approvalBrief.took", { time });
  return cost && t("server.approvalBrief.cost", { cost });
}

/** Only indices into the current request. Never accept provider prose. */
function picksFrom(body: unknown, count: number): number[] | null {
  if (typeof body !== "object" || body === null) return null;
  if (Object.keys(body).length !== 2 || !("work" in body && "why" in body))
    return null;
  const { work, why } = body;
  const isSent = (pick: unknown): pick is number =>
    Number.isInteger(pick) && Number(pick) >= 0 && Number(pick) < count;
  return isSent(work) &&
    Array.isArray(why) &&
    why.length <= MAX_WHY &&
    why.every(isSent) &&
    new Set([work, ...why]).size === why.length + 1
    ? [work, ...why]
    : null;
}

/**
 * Keep the title and quote selected observations separately, in source
 * order. Never splice a quote, or isolate a sentence from unrestricted
 * prose. The full reason remains on the item even with AI off.
 */
function selectedLines(
  lines: ApprovalBriefLine[],
  observations: (string | null)[],
  picks: number[],
) {
  const [title, description] = lines;
  if (!title || !description) return lines;
  const selected = observations.flatMap((text, i) =>
    text && picks.includes(i + 1) ? [{ ...description, text }] : [],
  );
  return selected.length ? [title, ...selected] : lines;
}

/** Keep only validated picks. Recheck access and all sources on every read. */
export function createApprovalBriefs({
  pool,
  gateway,
  now = Date.now,
  waitMs = WAIT_MS,
}: {
  pool: Pool;
  gateway: AiGateway;
  now?: () => number;
  waitMs?: number;
}) {
  const kept = new Map<string, { picks: number[]; written_at: string }>();
  const writing = new Map<string, Promise<void>>();

  /** What this person's brief is made from now, or the answer when Hum would write none. */
  async function look(person: string, id: string) {
    const read = await readApprovalPastWork(pool, person, id, now());
    if ("error" in read) return read;
    const { site, item, past } = read;
    if (!(await gateway.ready(site, FEATURE))) return OFF;
    const own = ownWords(item);
    if (!own) return NOTHING;
    const { lines } = own;
    const key = createHash("sha256")
      .update(JSON.stringify([id, site, item.facts.work_type, lines, past]))
      .digest("hex");
    if (item.state !== "waiting" && !kept.has(key)) return NOTHING;
    return { site, item, past, ...own, key };
  }
  type Found = Extract<Awaited<ReturnType<typeof look>>, { key: string }>;

  function answerFrom({
    item,
    past,
    lines,
    observations,
    key,
  }: Found): ApprovalBrief {
    const written = kept.get(key);
    if (!written) return UNWRITTEN;
    const { picks, written_at } = written;
    const took = pastLine(past);
    return {
      ai_on: true,
      ready: true,
      brief: {
        lines: [
          ...selectedLines(lines, observations, picks),
          ...(took ? [{ text: took, source: null }] : []),
        ],
        written_at,
        facts_version: item.facts_version,
        past,
      },
    };
  }

  async function writeFor({ site, item, sentences, key }: Found) {
    const sent = await gateway.send(
      site,
      FEATURE,
      { work_type: item.facts.work_type, sentences },
      AbortSignal.timeout(waitMs),
    );
    const found =
      sent.sent && sent.status >= 200 && sent.status < 300
        ? picksFrom(sent.body, sentences.length)
        : null;
    if (found === null) return;
    const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
    if (oldest) kept.delete(oldest);
    kept.set(key, { picks: found, written_at: new Date(now()).toISOString() });
  }

  /** What is written for this approval now. Asks the AI nothing. */
  async function read(
    person: string,
    id: string,
  ): Promise<ApprovalBrief | Refused> {
    const found = await look(person, id);
    return "key" in found ? answerFrom(found) : found;
  }

  return {
    read,

    /** Has the AI write it, unless it is already written from the same words and figures. */
    async write(person: string, id: string): Promise<ApprovalBrief | Refused> {
      const asked = await look(person, id);
      if (!("key" in asked)) return asked;
      if (kept.has(asked.key)) return answerFrom(asked);
      // One from before AI was switched off comes to nothing: don't wait on it.
      const asking = `${asked.key}:${await aiPeriod(pool, asked.site, [FEATURE])}`;
      let job = writing.get(asking);
      if (!job) {
        if (writing.size >= MAX_WRITING) return UNWRITTEN;
        job = writeFor(asked).finally(() => writing.delete(asking));
        writing.set(asking, job);
      }
      await job;
      // Access, the switch or the facts may have changed while the AI wrote.
      return read(person, id);
    },
  };
}

/** The approval and its similar past work, as this person may see both now. */
export async function readApprovalPastWork(
  pool: Pool,
  person: string,
  id: string,
  now: number,
): Promise<
  { site: string; item: ApprovalItem; past: ApprovalPastWork } | Refused
> {
  const site = await approvalSite(pool, person, id);
  if (!site) return { error: "not_found" };
  const reader = { id: person, held: await rolesAt(pool, person, site) };
  if (!mayDo(reader.held, "decideWorkOrderApproval"))
    return { error: "role_refused" };
  const item = await approvalItem(pool, id, reader);
  if ("error" in item) return item;
  const past = await readSnapshot(pool, (db) =>
    readPastWork(db, reader, item.work_order.id, now),
  );
  return { site, item, past };
}
