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
import type { AiGateway } from "./ai.ts";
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

/**
 * What the work is and why, in the work order's own words: its title and its
 * description, whole. Null when either is missing, isn't brief or reads as
 * safety (AI rule 5), since a brief that left part of it out could mislead.
 */
function ownWords({ work_order, facts }: ApprovalItem) {
  const { title, title_by } = work_order;
  const why = facts.description?.trim() ?? "";
  const reasons = sentencesOf(why);
  const sentences = [title, ...reasons];
  if (
    reasons.length === 0 ||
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
    { text: why, source: "description", ...(by && { by }) },
  ];
  return { lines, sentences };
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

/**
 * Whether the AI found a reason among the sentences it was sent, or null when
 * its answer isn't one Hum can use. Which ones it names changes nothing.
 */
function foundReason(body: unknown, count: number): boolean | null {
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
    ? why.length > 0
    : null;
}

/**
 * The approver's brief (AI rule 13, #1492). Hum composes all of it: the work
 * order's title and recorded reason, whole and named as such, then what similar
 * work took and cost. The AI only says whether those words give a reason, and
 * without one there is no brief. So it can hold a brief back, but never choose,
 * change or leave out a word in it, and no figure or other record leaves Hum.
 *
 * Only that answer is kept, in memory, under exactly what the reader may see
 * now. Every read takes that again, so nobody gets a brief written from
 * records or costs they can't open. A restart forgets them.
 */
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
  /** When each was written, or null when the AI found no reason in the words. */
  const kept = new Map<string, string | null>();
  const writing = new Map<string, Promise<void>>();

  /** What this person's brief is made from now, or the answer when Hum would write none. */
  async function look(person: string, id: string) {
    const read = await readApprovalPastWork(pool, person, id, now());
    if ("error" in read) return read;
    const { site, item, past } = read;
    if (!(await gateway.ready(site, FEATURE))) return OFF;
    const own = ownWords(item);
    if (!own) return NOTHING;
    const { lines, sentences } = own;
    const key = createHash("sha256")
      .update(JSON.stringify([id, site, item.facts.work_type, lines, past]))
      .digest("hex");
    if (item.state !== "waiting" && !kept.has(key)) return NOTHING;
    return { site, item, past, lines, sentences, key };
  }
  type Found = Extract<Awaited<ReturnType<typeof look>>, { key: string }>;

  function answerFrom({ item, past, lines, key }: Found): ApprovalBrief {
    const written_at = kept.get(key);
    if (written_at === undefined) return UNWRITTEN;
    if (written_at === null) return NOTHING;
    const took = pastLine(past);
    return {
      ai_on: true,
      ready: true,
      brief: {
        lines: [...lines, ...(took ? [{ text: took, source: null }] : [])],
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
        ? foundReason(sent.body, sentences.length)
        : null;
    if (found === null) return;
    const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
    if (oldest) kept.delete(oldest);
    kept.set(key, found ? new Date(now()).toISOString() : null);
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
      let job = writing.get(asked.key);
      if (!job) {
        if (writing.size >= MAX_WRITING) return UNWRITTEN;
        job = writeFor(asked).finally(() => writing.delete(asked.key));
        writing.set(asked.key, job);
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
