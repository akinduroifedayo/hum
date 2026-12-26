import { createHash } from "node:crypto";
import { t } from "@hum/i18n/server";
import {
  plainQuoteText,
  readsAsSafety,
  type SimilarFix,
  type SimilarFixSummary,
} from "@hum/session";
import type { Pool } from "pg";
import type { AiGateway } from "./ai.ts";
import { plainLine, withoutMoney } from "./money-text.ts";
import type { WorkOrdersService } from "./work-orders.ts";

const FEATURE = "similar_fixes";
/** Past the reader's three seconds, so a slow answer is there the next time. */
const WAIT_MS = 10_000;
/** Each request holds a database connection until the AI answers. */
const MAX_WRITING = 3;
const MAX_KEPT = 500;
const MAX_CHARS = 240;
/** A longer note is no short finding, and could not be shown whole. */
const MAX_FACT = 80;

/** Why the list itself can't be read. */
type Refused = Extract<
  Awaited<ReturnType<WorkOrdersService["similarFixes"]>>,
  { error: unknown }
>;

const OFF = { ai_on: false, ready: false, summary: null } as const;
const NOTHING = { ai_on: true, ready: false, summary: null } as const;
const UNWRITTEN = { ai_on: true, ready: true, summary: null } as const;

/** What the AI chose: one earlier repair, and which of its facts to show. */
interface Choice {
  fix: number;
  cause: boolean;
  remedy: boolean;
  part: number | null;
}
interface Written {
  choice: Choice;
  written_at: string;
}

/** What Hum may both send and show of one earlier work order. */
interface Facts {
  problem: string | null;
  cause: string | null;
  remedy: string | null;
  parts: string[];
}

const isSafety = (text: string) => readsAsSafety(plainQuoteText(text));

/**
 * Typed text as a fact on one line: none of it when any reads as a safety step
 * (AI rule 5), and without what may be money (rule 14).
 */
function factOf(text: string | null): string | null {
  // Line breaks first: `plainQuoteText` also joins a word split by one.
  if (!text || isSafety(text)) return null;
  const line = plainLine(text);
  const kept = isSafety(line) ? null : withoutMoney(line);
  const fact = kept?.replace(/[\s.,;:]+$/, "");
  return fact && [...fact].length <= MAX_FACT && !isSafety(fact) ? fact : null;
}

const factsOf = (fixes: readonly SimilarFix[]): Facts[] =>
  fixes.map((fix) => ({
    problem: factOf(fix.problem),
    cause: factOf(fix.cause),
    remedy: factOf(fix.remedy),
    parts: fix.parts.flatMap(({ name }) => factOf(name) ?? []),
  }));

const hasFinding = ({ cause, remedy, parts }: Facts) =>
  !!cause || !!remedy || parts.length > 0;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The AI's answer, or null unless it is exactly a choice among the facts sent. */
function choiceFrom(body: unknown, facts: readonly Facts[]): Choice | null {
  if (!isObject(body) || Object.keys(body).length !== 4) return null;
  const { fix, cause, remedy, part } = body;
  const chosen = Number.isInteger(fix) ? facts[fix as number] : undefined;
  if (
    !chosen ||
    typeof cause !== "boolean" ||
    typeof remedy !== "boolean" ||
    (cause && !chosen.cause) ||
    (remedy && !chosen.remedy) ||
    (part !== null &&
      !(Number.isInteger(part) && chosen.parts[part as number])) ||
    (!cause && !remedy && part === null)
  )
    return null;
  return { fix, cause, remedy, part } as Choice;
}

const sameWords = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The middle time of two or more, to the nearest five minutes. */
function usualTime(fixes: readonly SimilarFix[]): string | null {
  const times = fixes
    .map((fix) => fix.worked_ms)
    .filter((ms) => ms > 0)
    .sort((a, b) => a - b);
  if (times.length < 2) return null;
  const middle = times.slice(
    Math.ceil(times.length / 2) - 1,
    Math.floor(times.length / 2) + 1,
  );
  const mean = middle.reduce((sum, ms) => sum + ms, 0) / middle.length;
  const minutes = Math.max(1, Math.round(mean / (5 * 60_000))) * 5;
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  if (hours === 0) return t("server.similarFixes.minutes", { minutes: rest });
  return rest === 0
    ? t("server.similarFixes.hours", { hours })
    : t("server.similarFixes.hoursMinutes", { hours, minutes: rest });
}

/**
 * Hum's own sentences for a choice, in the reader's language. The words are the
 * records', and Hum counts the work orders that say the same and works out the
 * time, so nothing the AI wrote is shown.
 */
function linesFor(
  { fix, cause, remedy, part }: Choice,
  fixes: readonly SimilarFix[],
): string | null {
  const facts = factsOf(fixes);
  const chosen = facts[fix];
  if (!chosen) return null;
  const label = (name: string, says: (facts: Facts) => boolean) =>
    fixes.length === 1
      ? name
      : t("server.similarFixes.count", {
          label: name,
          found: facts.filter(says).length,
          all: fixes.length,
        });
  const lines: string[] = [];
  const add = (text: string) => {
    if ([...lines, text].join(" ").length <= MAX_CHARS) lines.push(text);
  };
  const say = (
    name: string,
    fact: string | null | undefined,
    all: (facts: Facts) => (string | null)[],
  ) => {
    if (!fact) return;
    const says = (facts: Facts) =>
      all(facts).some((other) => other !== null && sameWords(other, fact));
    add(t("server.similarFixes.fact", { label: label(name, says), fact }));
  };
  if (cause)
    say(t("server.similarFixes.cause"), chosen.cause, (of) => [of.cause]);
  if (remedy)
    say(t("server.similarFixes.remedy"), chosen.remedy, (of) => [of.remedy]);
  if (part !== null)
    say(t("server.similarFixes.part"), chosen.parts[part], (of) => of.parts);
  if (lines.length === 0) return null;
  const time = usualTime(fixes);
  if (time) add(t("server.similarFixes.usualTime", { time }));
  const text = lines.join(" ");
  return isSafety(text) ? null : text;
}

/**
 * The AI lines over Similar past fixes (AI rule 14, #1477). Each is kept in
 * memory under the exact list it was written from, and every read takes that
 * list again as the reader may see it now, so nobody gets words written from
 * records they can't open. A restart forgets them, and they are written again.
 */
export function createSimilarFixSummaries({
  pool,
  gateway,
  similarFixes,
  now = Date.now,
  waitMs = WAIT_MS,
}: {
  pool: Pool;
  gateway: AiGateway;
  similarFixes: WorkOrdersService["similarFixes"];
  now?: () => number;
  waitMs?: number;
}) {
  const kept = new Map<string, Written>();
  const writing = new Map<string, Promise<Written | null>>();

  /** The list as this person may see it now with what it would send, or the answer when Hum would write nothing. */
  async function look(person: string, id: string) {
    const list = await similarFixes(person, id);
    if ("error" in list) return list;
    const { rows } = await pool.query<{ site: string }>(
      "SELECT site_id AS site FROM work_order WHERE id = $1::uuid",
      [id],
    );
    const site = rows[0]?.site;
    if (!site || !(await gateway.ready(site, FEATURE))) return OFF;
    const facts = factsOf(list.fixes);
    if (!facts.some(hasFinding)) return NOTHING;
    const key = createHash("sha256")
      .update(JSON.stringify([id, site, list.fixes]))
      .digest("hex");
    return { site, fixes: list.fixes, facts, key };
  }
  type Found = Extract<Awaited<ReturnType<typeof look>>, { key: string }>;

  function answerFrom({ fixes, key }: Found): SimilarFixSummary {
    const written = kept.get(key);
    const text = written && linesFor(written.choice, fixes);
    return text
      ? {
          ai_on: true,
          ready: true,
          summary: { text, written_at: written.written_at, fixes },
        }
      : UNWRITTEN;
  }

  async function writeFor({ site, fixes, facts, key }: Found) {
    const sent = await gateway.send(
      site,
      FEATURE,
      {
        fixes: facts.map((of, at) =>
          JSON.stringify({
            ...of,
            same_asset: fixes[at]?.other_asset === null,
          }),
        ),
      },
      AbortSignal.timeout(waitMs),
    );
    const choice =
      sent.sent && sent.status >= 200 && sent.status < 300
        ? choiceFrom(sent.body, facts)
        : null;
    if (!choice) return null;
    const written = { choice, written_at: new Date(now()).toISOString() };
    const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
    if (oldest) kept.delete(oldest);
    kept.set(key, written);
    return written;
  }

  /** What is written for the list now. Asks the AI nothing. */
  async function read(
    person: string,
    id: string,
  ): Promise<SimilarFixSummary | Refused> {
    const found = await look(person, id);
    return "key" in found ? answerFrom(found) : found;
  }

  return {
    read,

    /** Has the AI write it, unless it is already written for this list. */
    async write(
      person: string,
      id: string,
    ): Promise<SimilarFixSummary | Refused> {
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
      // Access, the switch or the list may have changed while the AI wrote.
      return read(person, id);
    },
  };
}
