import { createHash } from "node:crypto";
import {
  readsAsSafety,
  type SimilarFix,
  type SimilarFixSummary,
} from "@hum/session";
import type { Pool } from "pg";
import type { AiGateway } from "./ai.ts";
import { countsWereSent, namesMoney, withoutMoney } from "./money-text.ts";
import { supportedAnswer } from "./report-summary.ts";
import type { WorkOrdersService } from "./work-orders.ts";

const FEATURE = "similar_fixes";
/** Past the reader's three seconds, so a slow answer is there the next time. */
const WAIT_MS = 10_000;
/** Each request holds a database connection until the AI answers. */
const MAX_WRITING = 3;
const MAX_KEPT = 500;
const MAX_CHARS = 240;

const NONE: SimilarFixSummary = { ready: false, summary: null };
const UNWRITTEN: SimilarFixSummary = { ready: true, summary: null };

interface Written {
  text: string;
  written_at: string;
}

/** Typed text for the AI, without the money `withoutMoney` finds (AI rule 14) or a safety step (rule 5). */
function sendable(text: string | null): string | null {
  const kept = text && withoutMoney(text);
  return kept && !readsAsSafety(kept) ? kept : null;
}

function timeText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  // i18n-ignore: units for the AI to read, whatever the language
  return [hours && `${hours} h`, rest && `${rest} min`]
    .filter(Boolean)
    .join(" ");
}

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
  const five = 5 * 60_000;
  return timeText(Math.max(1, Math.round(mean / five)) * five);
}

/** What the AI gets of the list, or null when it says nothing of what fixed it. */
function payloadOf(fixes: readonly SimilarFix[], language: string) {
  const sent = fixes.map((fix) => ({
    problem: sendable(fix.problem),
    cause: sendable(fix.cause),
    remedy: sendable(fix.remedy),
    parts: fix.parts.flatMap(({ name, quantity }) => {
      const kept = sendable(name);
      return kept ? [{ name: kept, quantity }] : [];
    }),
    time: timeText(fix.worked_ms) || null,
    same_asset: fix.other_asset === null,
  }));
  if (!sent.some((fix) => fix.cause || fix.remedy || fix.parts.length > 0))
    return null;
  const usual_time = usualTime(fixes);
  return {
    fixes: sent.map((fix) => JSON.stringify(fix)),
    language,
    ...(usual_time && { usual_time }),
  };
}

function summaryText(
  body: unknown,
  { fixes, usual_time }: { fixes: string[]; usual_time?: string },
): string | null {
  const text = supportedAnswer(body, [...fixes, usual_time ?? ""])?.trim();
  return text &&
    text.length <= MAX_CHARS &&
    text.split(/\s*\n\s*/).length <= 2 &&
    !namesMoney(text) &&
    countsWereSent(text, fixes) &&
    !readsAsSafety(text)
    ? text.replace(/\s+/g, " ")
    : null;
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

  /** The list as this person may see it now, and what it would send; null when there is nothing to write. */
  async function look(person: string, id: string) {
    const list = await similarFixes(person, id);
    if ("error" in list) return list;
    if (list.fixes.length === 0) return null;
    const { rows } = await pool.query<{ id: string; language: string }>(
      `SELECT s.id, s.language FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE w.id = $1::uuid`,
      [id],
    );
    const site = rows[0];
    const payload = site && payloadOf(list.fixes, site.language);
    if (!payload || !(await gateway.ready(site.id, FEATURE))) return null;
    const key = createHash("sha256")
      .update(JSON.stringify([id, site, list.fixes]))
      .digest("hex");
    return { site: site.id, fixes: list.fixes, payload, key };
  }
  type Look = Exclude<Awaited<ReturnType<typeof look>>, null>;
  type Found = Exclude<Look, { error: unknown }>;

  function answerFrom({ fixes, key }: Found): SimilarFixSummary {
    const written = kept.get(key);
    return written
      ? { ready: true, summary: { ...written, fixes } }
      : UNWRITTEN;
  }

  async function writeFor({ site, payload, key }: Found) {
    const sent = await gateway.send(
      site,
      FEATURE,
      payload,
      AbortSignal.timeout(waitMs),
    );
    const text =
      sent.sent && sent.status >= 200 && sent.status < 300
        ? summaryText(sent.body, payload)
        : null;
    if (!text) return null;
    const written = { text, written_at: new Date(now()).toISOString() };
    const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
    if (oldest) kept.delete(oldest);
    kept.set(key, written);
    return written;
  }

  /** What is written for the list now. Asks the AI nothing. */
  async function read(person: string, id: string) {
    const found = await look(person, id);
    if (!found) return NONE;
    return "error" in found ? found : answerFrom(found);
  }

  return {
    read,

    /** Has the AI write it, unless it is already written for this list. */
    async write(person: string, id: string) {
      const asked = await look(person, id);
      if (!asked) return NONE;
      if ("error" in asked) return asked;
      if (kept.has(asked.key)) return answerFrom(asked);
      let job = writing.get(asked.key);
      if (!job) {
        if (writing.size >= MAX_WRITING) return UNWRITTEN;
        job = writeFor(asked).finally(() => writing.delete(asked.key));
        writing.set(asked.key, job);
      }
      if (!(await job)) return UNWRITTEN;
      // Access, the switch or the list may have changed while the AI wrote.
      return read(person, id);
    },
  };
}
