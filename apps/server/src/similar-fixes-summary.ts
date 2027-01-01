import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { t } from "@hum/i18n/server";
import type {
  SimilarFixFact as Fact,
  SameProblemEvidence,
  SimilarFix,
  SimilarFixClaim,
  SimilarFixSummary,
} from "@hum/session";
import type { Pool } from "pg";
import { type AiGateway, aiPeriod } from "./ai.ts";
import type { PagesOf } from "./document-pages.ts";
import type { DocumentsService } from "./documents.ts";
import {
  createManualSupport,
  type Manual,
  manualsIn,
} from "./manual-support.ts";
import { markOf } from "./similar-fixes.ts";
import type { WorkOrdersService } from "./work-orders.ts";

const FEATURE = "similar_fixes";
/** Past the reader's three seconds, so a slow answer is there the next time. */
const WAIT_MS = 10_000;
/** The facts a manual page can back. */
const BACKED = ["same_part", "same_remedy"] as const;
/** What the lines wait for a manual, inside the reader's three seconds. */
const MANUAL_WAIT_MS = 1_500;
/** Each request holds a database connection until the AI answers. */
const MAX_WRITING = 3;
const MAX_KEPT = 500;
/** How often Hum reads again for an answer whose records changed meanwhile. */
const MAX_TRIES = 3;
type Refused = Extract<
  Awaited<ReturnType<WorkOrdersService["similarFixes"]>>,
  { error: unknown }
>;

const OFF = { ai_on: false, ready: false, summary: null } as const;
const UNWRITTEN = { ai_on: true, ready: true, summary: null } as const;

/**
 * All Hum sends: how many work orders it counted, and what it found in them
 * itself. Numbers only, so nothing a person typed can leave with them. A fact
 * Hum can't support is left out.
 */
interface Facts {
  work_orders: number;
  same_cause?: number;
  same_remedy?: number;
  same_part?: number;
  same_asset?: number;
  usual_minutes?: number;
}
/** What a fact was counted from. It stays in Hum. */
interface Support {
  work_order_ids: string[];
  /** The shared words a manual page has to name; empty when none could back the fact. */
  phrases: string[];
}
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

interface Counted extends Support {
  count: number;
}
const idsOf = (fixes: readonly SimilarFix[]) => fixes.map(({ id }) => id);

/** The most work orders that hold one and the same text, and which. */
function mostAlike(
  fixes: readonly SimilarFix[],
  texts: (fix: SimilarFix) => (string | null)[],
): Counted | null {
  const found = new Map<string, SimilarFix[]>();
  // A dash or an invisible character says nothing.
  for (const fix of fixes)
    for (const text of new Set(texts(fix).map((text) => text?.trim() ?? "")))
      if (/[\p{L}\p{N}]/u.test(text))
        found.set(text, [...(found.get(text) ?? []), fix]);
  const most = Math.max(0, ...[...found.values()].map((on) => on.length));
  const first = [...found.values()].find((on) => on.length === most);
  if (!first || !pattern(most)) return null;
  return {
    count: most,
    work_order_ids: idsOf(first),
    // Two parts on the same work orders are both what the sentence is about.
    phrases: [...found]
      .filter(
        ([, on]) => on.length === most && on.every((f, i) => f === first[i]),
      )
      .map(([text]) => text),
  };
}

/**
 * The middle time, when at least two work orders took about that long: 40 min
 * and 200 min have no usual time. Under half an hour it keeps the minute, since
 * five minutes would change what it says. The rounded time has to hold too: 1
 * min and 2 min are not "about 2 min", and half a minute is not "about 1 min".
 */
function usualMinutes(fixes: readonly SimilarFix[]): Counted | null {
  const minutesOf = (fix: SimilarFix) => fix.worked_ms / 60_000;
  const times = fixes
    .map(minutesOf)
    .filter((minutes) => minutes > 0)
    .sort((a, b) => a - b);
  const middle = times.slice(
    Math.ceil(times.length / 2) - 1,
    Math.floor(times.length / 2) + 1,
  );
  const usual = middle.reduce((sum, time) => sum + time, 0) / middle.length;
  const step = usual < 30 ? 1 : 5;
  const shown = Math.round(usual / step) * step;
  const near = fixes.filter((fix) =>
    [usual, shown].every(
      (about) => minutesOf(fix) >= about / 1.5 && minutesOf(fix) <= about * 1.5,
    ),
  );
  return pattern(near.length) && shown
    ? { count: shown, work_order_ids: idsOf(near), phrases: [] }
    : null;
}

/** One word such as `Replaced` is on any page. */
const saysEnough = (remedy: string) => /\S\s+\S/u.test(remedy);

/**
 * What an answer with sources counts: the work with the open one's recorded
 * problem where any has it, so nothing unrelated passes for a pattern of that
 * problem, and otherwise the whole list.
 */
function matchedFixes(
  fixes: readonly SimilarFix[],
  same: (fix: SimilarFix) => boolean,
): readonly SimilarFix[] {
  const matching = fixes.filter(same);
  return matching.length > 0 ? matching : fixes;
}

/** What these work orders have in common, or null when Hum can't tell. */
function factsOf(
  fixes: readonly SimilarFix[],
  onAsset: boolean,
): { facts: Facts; support: Partial<Record<Fact, Support>> } | null {
  const same_cause = mostAlike(fixes, (fix) => [fix.cause]);
  const same_remedy = mostAlike(fixes, (fix) => [fix.remedy]);
  const same_part = mostAlike(fixes, (fix) => fix.parts.map((p) => p.name));
  const usual_minutes = usualMinutes(fixes);
  if (!(same_cause || same_remedy || same_part || usual_minutes)) return null;
  const here = fixes.filter((fix) => fix.other_asset === null);
  const same_asset =
    onAsset && pattern(here.length)
      ? { count: here.length, work_order_ids: idsOf(here), phrases: [] }
      : null;
  const facts: Facts = { work_orders: fixes.length };
  const support: Partial<Record<Fact, Support>> = {};
  // A manual that names a cause would make a recorded one look established.
  for (const [fact, counted, backs] of [
    ["same_cause", same_cause, () => false],
    ["same_remedy", same_remedy, saysEnough],
    ["same_part", same_part, () => true],
    ["same_asset", same_asset, () => false],
    ["usual_minutes", usual_minutes, () => false],
  ] as const) {
    if (!counted) continue;
    facts[fact] = counted.count;
    support[fact] = {
      work_order_ids: counted.work_order_ids,
      phrases: counted.phrases.filter(backs),
    };
  }
  return { facts, support };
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
 *
 * `sources` asks for another answer, with what each sentence rests on (#1695).
 * It is counted otherwise, so nothing kept or being written for one answer is
 * used for the other. Without it the lines count the whole list, as they always
 * have, so unrelated work can read as a pattern.
 *
 * With sources, only listed work with the open one's recorded problem is
 * counted where there is any (`matchedFixes`), and a single one gets no lines.
 * A sentence names the work orders it was counted from, and a manual page only
 * when Hum itself found the shared part or remedy on it, word for word. The AI
 * is never told of a manual and can't name one. `same_problem` is Hum's own
 * evidence beside those lines, for the one listed work order with the same
 * recorded problem: it needs no answer from the AI, and nothing about it is sent.
 *
 * Every answer is checked after the last thing it waited for (`settled`).
 */
export function createSimilarFixSummaries({
  pool,
  gateway,
  similarFixes,
  technicalDocuments,
  pagesOf,
  now = Date.now,
  waitMs = WAIT_MS,
}: {
  pool: Pool;
  gateway: AiGateway;
  similarFixes: WorkOrdersService["similarFixes"];
  technicalDocuments: DocumentsService["technicalFor"];
  pagesOf: PagesOf;
  now?: () => number;
  waitMs?: number;
}) {
  const kept = new Map<string, Written>();
  const writing = new Map<string, Promise<void>>();
  const manualSupport = createManualSupport(pagesOf);

  /** The list as this person may see it now with what it would send, or the answer when Hum would write nothing. */
  async function look(person: string, id: string, sources: boolean) {
    const list = await similarFixes(person, id);
    if ("error" in list) return list;
    const { rows } = await pool.query<{ site: string; on_asset: boolean }>(
      `SELECT site_id AS site, asset_id IS NOT NULL AS on_asset
       FROM work_order WHERE id = $1::uuid`,
      [id],
    );
    const { site, on_asset } = rows[0] ?? {};
    if (!site || !(await gateway.ready(site, FEATURE))) return OFF;
    const same = ({ id }: SimilarFix) => list.same_problem.includes(id);
    const matching = sources ? list.fixes.filter(same) : [];
    // One matching work order has nothing in common with itself, so no lines.
    const over = sources ? matchedFixes(list.fixes, same) : list.fixes;
    const counted = factsOf(over, on_asset === true);
    return {
      site,
      sources,
      fixes: list.fixes,
      match: matching.length === 1 ? matching[0] : undefined,
      counted: counted && {
        ...counted,
        ids: idsOf(over),
        key: createHash("sha256")
          .update(
            JSON.stringify([sources, id, site, counted.facts, list.fixes]),
          )
          .digest("hex"),
      },
    };
  }
  type Found = Extract<Awaited<ReturnType<typeof look>>, { site: string }>;
  type Writable = Found & { counted: NonNullable<Found["counted"]> };

  /**
   * The manuals the reader may open now, asked only where a page could be
   * cited. A guest may read the work and not its documents: then none.
   */
  async function manualsFor(
    person: string,
    id: string,
    { sources, match, counted }: Found,
    shown: readonly Fact[],
  ): Promise<Manual[]> {
    if (!sources) return [];
    if (!match && !shown.some((fact) => counted?.support[fact]?.phrases.length))
      return [];
    const documents = await technicalDocuments(person, id);
    return "error" in documents ? [] : manualsIn(documents.groups);
  }

  /** What a page could name for the matching work order, in the order it is tried. */
  const namesOf = (match: SimilarFix) =>
    [
      ["part", match.parts.map(({ name }) => name)],
      [
        "remedy",
        match.remedy && saysEnough(match.remedy) ? [match.remedy] : [],
      ],
    ] as const;

  async function lookUpMatch({ match }: Found, manuals: Manual[]) {
    if (!match) return;
    for (const [, phrases] of namesOf(match)) {
      if (phrases.length === 0) continue;
      await manualSupport.look(manuals, phrases);
      if (manualSupport.find(manuals, phrases)) return;
    }
  }

  function pageFor(
    match: SimilarFix,
    manuals: Manual[],
  ): SameProblemEvidence["manual_page"] {
    for (const [names, phrases] of namesOf(match)) {
      if (phrases.length === 0) continue;
      const page = manualSupport.find(manuals, phrases);
      if (page) return { ...page, names };
      // A part's page may still come, and would go before a remedy's.
      if (!manualSupport.read(manuals, phrases)) return null;
    }
    return null;
  }

  function evidenceOf(
    found: Found,
    manuals: Manual[],
  ): { same_problem?: SameProblemEvidence } {
    const { match } = found;
    if (!match) return {};
    void lookUpMatch(found, manuals);
    return {
      same_problem: {
        work_order_id: match.id,
        code: match.code,
        problem: match.problem,
        remedy: match.remedy,
        parts: match.parts,
        manual_page: pageFor(match, manuals),
      },
    };
  }

  const atMost = (reading: Promise<unknown>) =>
    Promise.race([reading, delay(MANUAL_WAIT_MS, undefined, { ref: false })]);

  /** Reads the manuals for each sentence that a page could back. */
  const lookUp = (
    { counted: { support } }: Writable,
    manuals: Manual[],
    facts: readonly Fact[],
  ) =>
    Promise.all(
      facts.map((fact) => {
        const phrases = support[fact]?.phrases ?? [];
        return phrases.length > 0
          ? manualSupport.look(manuals, phrases)
          : undefined;
      }),
    );

  /** The answer from what was read, with nothing left to wait for. */
  function answerFrom(
    found: Found,
    written: Written | undefined,
    manuals: Manual[],
  ): SimilarFixSummary {
    const { sources, fixes, counted } = found;
    const same = evidenceOf(found, manuals);
    if (!counted) return { ai_on: true, ready: false, summary: null, ...same };
    if (!written) return { ...UNWRITTEN, ...same };
    const { facts, support, ids } = counted;
    // For a manual added since: the lines don't wait, and the next read has it.
    void lookUp({ ...found, counted }, manuals, written.show);
    const claims = written.show.map((fact): SimilarFixClaim => {
      const { work_order_ids = [], phrases = [] } = support[fact] ?? {};
      return {
        about: fact,
        text: SENTENCES[fact](facts[fact] ?? 0, facts.work_orders),
        work_order_ids,
        manual_page: manualSupport.find(manuals, phrases),
      };
    });
    return {
      ai_on: true,
      ready: true,
      summary: {
        text: claims.map(({ text }) => text).join(" "),
        written_at: written.written_at,
        ...(sources && { claims, counted: ids }),
        fixes,
      },
      ...same,
    };
  }

  /**
   * The answer as things stand once nothing is left to wait for. Whatever it
   * says was read between two equal marks, and the second is the last thing Hum
   * waits for: a record taken away before it changes the mark, and Hum reads
   * again. After `MAX_TRIES` it says nothing is written.
   */
  async function settled(
    person: string,
    id: string,
    sources: boolean,
  ): Promise<SimilarFixSummary | Refused> {
    let last = "";
    for (let tries = 0; tries <= MAX_TRIES; tries += 1) {
      const found = await look(person, id, sources);
      if (!("site" in found)) return found;
      const written = found.counted ? kept.get(found.counted.key) : undefined;
      const manuals = await manualsFor(person, id, found, written?.show ?? []);
      const orders = [id, ...idsOf(found.fixes)];
      const documents = manuals.map(({ document_id }) => document_id);
      // It names the records it is a mark of, so other ones never look the same.
      const mark = JSON.stringify([
        orders,
        documents,
        await markOf(pool, person, orders, documents),
      ]);
      if (mark === last) return answerFrom(found, written, manuals);
      last = mark;
    }
    return UNWRITTEN;
  }

  async function writeFor({ site, counted: { facts, key } }: Writable) {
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
    { sources = false } = {},
  ): Promise<SimilarFixSummary | Refused> {
    if (!sources) return settled(person, id, false);
    const found = await look(person, id, true);
    if (!("site" in found)) return found;
    // No lines will follow, so this answer is the one that can have the page.
    if (!found.counted && found.match)
      await atMost(
        manualsFor(person, id, found, []).then((manuals) =>
          lookUpMatch(found, manuals),
        ),
      );
    return settled(person, id, true);
  }

  return {
    read,

    /** Has the AI write it, unless it is already written for this list. */
    async write(
      person: string,
      id: string,
      { sources = false } = {},
    ): Promise<SimilarFixSummary | Refused> {
      const found = await look(person, id, sources);
      if (!("site" in found)) return found;
      const { counted } = found;
      if (!counted) return read(person, id, { sources });
      const { key } = counted;
      const asked = { ...found, counted };
      // One from before AI was switched off comes to nothing: don't wait on it.
      const asking = `${key}:${await aiPeriod(pool, found.site, [FEATURE])}`;
      let job = writing.get(asking);
      if (kept.has(key) || (!job && writing.size >= MAX_WRITING))
        return settled(person, id, sources);
      if (!job) {
        job = writeFor(asked).finally(() => writing.delete(asking));
        writing.set(asking, job);
      }
      // Side by side: a manual that takes longer is there the next time.
      await Promise.all([
        job,
        atMost(
          manualsFor(person, id, asked, BACKED).then((manuals) =>
            Promise.all([
              lookUp(asked, manuals, BACKED),
              lookUpMatch(asked, manuals),
            ]),
          ),
        ),
      ]);
      // Access, the switch or the list may have changed while the AI wrote.
      return settled(person, id, sources);
    },
  };
}
