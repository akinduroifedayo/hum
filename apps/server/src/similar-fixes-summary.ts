import { createHash } from "node:crypto";
import { t } from "@hum/i18n/server";
import type { SimilarFix, SimilarFixSummary } from "@hum/session";
import type { Pool } from "pg";
import type { AiGateway } from "./ai.ts";
import type { WorkOrdersService } from "./work-orders.ts";

const FEATURE = "similar_fixes";
/** Past the reader's three seconds, so a slow answer is there the next time. */
const WAIT_MS = 10_000;
/** Each request holds a database connection until the AI answers. */
const MAX_WRITING = 3;
const MAX_KEPT = 500;
type Refused = Extract<
  Awaited<ReturnType<WorkOrdersService["similarFixes"]>>,
  { error: unknown }
>;

const OFF = { ai_on: false, ready: false, summary: null } as const;
const NOTHING = { ai_on: true, ready: false, summary: null } as const;
const UNWRITTEN = { ai_on: true, ready: true, summary: null } as const;

/**
 * All Hum sends: how many work orders are on the list, and what it counted in
 * them itself. Numbers only, so nothing a person typed can leave with them. A
 * fact Hum can't support is left out.
 */
interface Facts {
  work_orders: number;
  same_cause?: number;
  same_remedy?: number;
  same_part?: number;
  same_asset?: number;
  usual_minutes?: number;
}
type Fact = Exclude<keyof Facts, "work_orders">;
interface Written {
  /** The facts the AI picked, in its order. */
  show: Fact[];
  written_at: string;
}

/** Hum's own sentence for each fact, in the reader's language. */
const SENTENCES: Record<Fact, (value: number, all: number) => string> = {
  same_cause: (count, all) =>
    t("server.similarFixes.sameCause", { count, all }),
  same_remedy: (count, all) =>
    t("server.similarFixes.sameRemedy", { count, all }),
  same_part: (count, all) => t("server.similarFixes.samePart", { count, all }),
  same_asset: (count, all) =>
    t("server.similarFixes.sameAsset", { count, all }),
  usual_minutes: (minutes) =>
    t("server.similarFixes.usualTime", { time: duration(minutes) }),
};
const MAX_SHOWN = 2;

/** `3 h 20 min`, in the reader’s language. */
export function duration(total: number): string {
  const [hours, minutes] = [Math.floor(total / 60), total % 60];
  if (hours === 0) return t("server.similarFixes.minutes", { minutes });
  return minutes === 0
    ? t("server.similarFixes.hours", { hours })
    : t("server.similarFixes.hoursMinutes", { hours, minutes });
}

/** Two or more, since one work order is no pattern. */
const pattern = (count: number) => (count >= 2 ? count : undefined);

/** The most work orders that hold one and the same text. */
function mostAlike(
  fixes: readonly SimilarFix[],
  texts: (fix: SimilarFix) => (string | null)[],
): number | undefined {
  const found = new Map<string, number>();
  // A dash or an invisible character says nothing.
  for (const fix of fixes)
    for (const text of new Set(texts(fix).map((text) => text?.trim() ?? "")))
      if (/[\p{L}\p{N}]/u.test(text))
        found.set(text, (found.get(text) ?? 0) + 1);
  return pattern(Math.max(0, ...found.values()));
}

/**
 * The middle time, when at least two work orders took about that long: 40 min
 * and 200 min have no usual time. Under half an hour it keeps the minute, since
 * five minutes would change what it says. The rounded time has to hold too: 1
 * min and 2 min are not "about 2 min", and half a minute is not "about 1 min".
 */
function usualMinutes(fixes: readonly SimilarFix[]): number | undefined {
  const times = fixes
    .map((fix) => fix.worked_ms / 60_000)
    .filter((minutes) => minutes > 0)
    .sort((a, b) => a - b);
  const middle = times.slice(
    Math.ceil(times.length / 2) - 1,
    Math.floor(times.length / 2) + 1,
  );
  const usual = middle.reduce((sum, time) => sum + time, 0) / middle.length;
  const step = usual < 30 ? 1 : 5;
  const shown = Math.round(usual / step) * step;
  const near = times.filter((time) =>
    [usual, shown].every((about) => time >= about / 1.5 && time <= about * 1.5),
  );
  return pattern(near.length) && shown;
}

/** What the listed work orders have in common, or null when Hum can't tell. */
function factsOf(fixes: readonly SimilarFix[], onAsset: boolean): Facts | null {
  const same_cause = mostAlike(fixes, (fix) => [fix.cause]);
  const same_remedy = mostAlike(fixes, (fix) => [fix.remedy]);
  const same_part = mostAlike(fixes, (fix) => fix.parts.map((p) => p.name));
  const usual_minutes = usualMinutes(fixes);
  if (!(same_cause || same_remedy || same_part || usual_minutes)) return null;
  const here = fixes.filter((fix) => fix.other_asset === null).length;
  return {
    work_orders: fixes.length,
    ...(same_cause && { same_cause }),
    ...(same_remedy && { same_remedy }),
    ...(same_part && { same_part }),
    ...(onAsset && pattern(here) && { same_asset: here }),
    ...(usual_minutes && { usual_minutes }),
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The facts the AI picked, or null unless it answered only with ones it was sent. */
function picksFrom(body: unknown, facts: Facts): Fact[] | null {
  if (!isObject(body) || Object.keys(body).length !== 1) return null;
  const { show } = body;
  const isSent = (pick: unknown): pick is Fact =>
    typeof pick === "string" &&
    Object.hasOwn(SENTENCES, pick) &&
    facts[pick as Fact] !== undefined;
  return Array.isArray(show) &&
    show.length > 0 &&
    show.length <= MAX_SHOWN &&
    show.every(isSent) &&
    new Set(show).size === show.length
    ? show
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
  const writing = new Map<string, Promise<void>>();

  /** The list as this person may see it now with what it would send, or the answer when Hum would write nothing. */
  async function look(person: string, id: string) {
    const list = await similarFixes(person, id);
    if ("error" in list) return list;
    const { rows } = await pool.query<{ site: string; on_asset: boolean }>(
      `SELECT site_id AS site, asset_id IS NOT NULL AS on_asset
       FROM work_order WHERE id = $1::uuid`,
      [id],
    );
    const { site, on_asset } = rows[0] ?? {};
    if (!site || !(await gateway.ready(site, FEATURE))) return OFF;
    const facts = factsOf(list.fixes, on_asset === true);
    if (!facts) return NOTHING;
    const key = createHash("sha256")
      .update(JSON.stringify([id, site, facts, list.fixes]))
      .digest("hex");
    return { site, fixes: list.fixes, facts, key };
  }
  type Found = Extract<Awaited<ReturnType<typeof look>>, { key: string }>;

  function answerFrom({ fixes, facts, key }: Found): SimilarFixSummary {
    const written = kept.get(key);
    if (!written) return UNWRITTEN;
    const text = written.show
      .map((fact) => SENTENCES[fact](facts[fact] ?? 0, facts.work_orders))
      .join(" ");
    return {
      ai_on: true,
      ready: true,
      summary: { text, written_at: written.written_at, fixes },
    };
  }

  async function writeFor({ site, facts, key }: Found) {
    const sent = await gateway.send(
      site,
      FEATURE,
      { ...facts },
      AbortSignal.timeout(waitMs),
    );
    const show =
      sent.sent && sent.status >= 200 && sent.status < 300
        ? picksFrom(sent.body, facts)
        : null;
    if (!show) return;
    const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
    if (oldest) kept.delete(oldest);
    kept.set(key, { show, written_at: new Date(now()).toISOString() });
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
