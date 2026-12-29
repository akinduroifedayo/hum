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
/** A longer sentence isn't brief, and one cut short could say something else. */
const MAX_SENTENCE = 300;
const MAX_SENTENCES = 40;
const MAX_WHY = 2;

type Refused = { error: "not_found" | "role_refused" };
type Sentence = Omit<ApprovalBriefLine, "quoted">;

const OFF = { ai_on: false, ready: false, brief: null } as const;
const NOTHING = { ai_on: true, ready: false, brief: null } as const;
const UNWRITTEN = { ai_on: true, ready: true, brief: null } as const;

/** The sentences the AI picked, by their place among those it was sent. */
interface Picks {
  work: number;
  why: number[];
}
interface Written extends Picks {
  written_at: string;
}

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

/**
 * The work order's own words, one whole sentence each. A paragraph that reads
 * as safety is left out whole, so the brief never shortens a safety step (AI
 * rule 5).
 */
function sentencesOf({ work_order, facts }: ApprovalItem): Sentence[] {
  const split = (text: string, by: Sentence["by"]) =>
    text
      .split(/\n\s*\n/)
      .filter((paragraph) => !readsAsSafety(paragraph))
      .flatMap((paragraph) => paragraph.split("\n"))
      .flatMap((line) => [...sentences.segment(line)])
      .map(({ segment }) => segment.trim())
      .filter((s) => /[\p{L}\p{N}]/u.test(s) && s.length <= MAX_SENTENCE)
      .map((text) => ({ text, ...(by && { by }) }));
  const { title, title_by } = work_order;
  return [
    ...(readsAsSafety(title) || title.length > MAX_SENTENCE
      ? []
      : [{ text: title, ...(title_by && { by: title_by }) }]),
    ...split(facts.description ?? "", facts.description_by),
  ].slice(0, MAX_SENTENCES);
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

/** The AI's picks, or null unless it answered only with sentences it was sent. */
function picksFrom(body: unknown, count: number): Picks | null {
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
    ? { work, why }
    : null;
}

/**
 * The approver's brief (AI rule 13, #1492): the AI picks which of the work
 * order's own sentences say what the work is and why, and Hum adds what
 * similar work took and cost. So it can't propose, score or decide anything,
 * and no figure or other record leaves Hum for it.
 *
 * Only the picks are kept, in memory, under exactly what the reader may see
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
  const kept = new Map<string, Written>();
  const writing = new Map<string, Promise<void>>();

  /** What this person's brief is made from now, or the answer when Hum would write none. */
  async function look(person: string, id: string) {
    const read = await readApprovalPastWork(pool, person, id, now());
    if ("error" in read) return read;
    const { site, item, past } = read;
    if (!(await gateway.ready(site, FEATURE))) return OFF;
    const words = sentencesOf(item);
    const took = pastLine(past);
    // The title alone is already on top of the screen.
    if (words.length === 0 || (words.length === 1 && !took)) return NOTHING;
    const key = createHash("sha256")
      .update(JSON.stringify([id, site, item.facts.work_type, words, past]))
      .digest("hex");
    if (item.state !== "waiting" && !kept.has(key)) return NOTHING;
    return { site, item, past, words, took, key };
  }
  type Found = Extract<Awaited<ReturnType<typeof look>>, { key: string }>;

  function answerFrom({ item, past, words, took, key }: Found): ApprovalBrief {
    const written = kept.get(key);
    if (!written) return UNWRITTEN;
    const { work, why, written_at } = written;
    return {
      ai_on: true,
      ready: true,
      brief: {
        lines: [
          ...[work, ...why].flatMap((at) => {
            const sentence = words[at];
            return sentence ? [{ ...sentence, quoted: true }] : [];
          }),
          ...(took ? [{ text: took, quoted: false }] : []),
        ],
        written_at,
        facts_version: item.facts_version,
        past,
      },
    };
  }

  async function writeFor({ site, item, words, key }: Found) {
    const sent = await gateway.send(
      site,
      FEATURE,
      {
        work_type: item.facts.work_type,
        sentences: words.map(({ text }) => text),
      },
      AbortSignal.timeout(waitMs),
    );
    const picks =
      sent.sent && sent.status >= 200 && sent.status < 300
        ? picksFrom(sent.body, words.length)
        : null;
    if (!picks) return;
    const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
    if (oldest) kept.delete(oldest);
    kept.set(key, { ...picks, written_at: new Date(now()).toISOString() });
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
