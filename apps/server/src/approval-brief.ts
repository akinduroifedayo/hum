import { createHash } from "node:crypto";
import { t } from "@hum/i18n/server";
import {
  type ApprovalBrief,
  type ApprovalBriefFact,
  type ApprovalBriefLine,
  type ApprovalItem,
  type EvidenceSource,
  formatLocale,
  intervalDay,
  intervalTime,
  MAX_BRIEF_LINES,
  urgencyLabels,
  workTypeLabels,
} from "@hum/session";
import type { AiGateway } from "./ai.ts";
import {
  APPROVAL_BRIEF,
  type ApprovalEvidenceReader,
  type ApprovalMoved,
  type ApprovalRefusal,
  type SeenApproval,
} from "./approval-evidence.ts";

const WAIT_MS = 10_000;
/** Each request holds a database connection until the AI answers. */
const MAX_WRITING = 3;
const MAX_KEPT = 500;

const OFF = { ai_on: false, ready: false, brief: null } as const;
const NOT_WAITING = { ai_on: true, ready: false, brief: null } as const;
const UNWRITTEN = { ai_on: true, ready: true, brief: null } as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A fact this evidence supports: what a provider is sent of it, and Hum's own line. */
type Fact = ApprovalBriefLine & { sent: string | number };

const least = <T>(items: readonly T[], by: (item: T) => number) =>
  items.reduce((a, b) => (by(b) < by(a) ? b : a));

const money = (currency: string, amount: number) =>
  new Intl.NumberFormat(formatLocale(), {
    style: "currency",
    currency,
    maximumFractionDigits: 4,
    trailingZeroDisplay: "stripIfInteger",
  }).format(amount);

function duration(ms: number): string {
  const total = Math.max(1, Math.round(ms / 60_000));
  const [hours, minutes] = [Math.floor(total / 60), total % 60];
  if (hours === 0) return t("server.approvalBrief.minutes", { minutes });
  return minutes === 0
    ? t("server.approvalBrief.hours", { hours })
    : t("server.approvalBrief.hoursMinutes", { hours, minutes });
}

/** What `count` of the `of` listed work orders took or cost, from `low` to `high`. */
function spread(
  what: "time" | "cost" | "costNoLabour",
  words: { count: number; of: number; low: string; high: string },
): string {
  const { count, of, low, high } = words;
  const who = count < of ? "some" : of === 2 ? "both" : "all";
  return t(
    `server.approvalBrief.${what}.${who}.${low === high ? "same" : "range"}`,
    words,
  );
}

/** The approval's own facts and its reader's similar work, worded in their language. */
export function factsOf(seen: SeenApproval): Fact[] {
  const { item, similar, request, pm, time_zone } = seen;
  const { work_type, urgency, finish_by, estimated_cost } = item.facts;
  const { id, code } = item.work_order;
  const facts: Fact[] = [];
  const add = (
    part: Fact["part"],
    fact: ApprovalBriefFact,
    text: string,
    sources: EvidenceSource[],
    sent: Fact["sent"] = sources.length,
  ) => facts.push({ part, fact, text, sources, sent });
  const when = (at: string) => ({
    day: intervalDay(at, { timeZone: time_zone }),
    time: intervalTime(at, time_zone),
  });

  const work: EvidenceSource[] = [{ kind: "work_order", id, code }];
  add(
    "what",
    "work_type",
    t("server.approvalBrief.workType", { type: workTypeLabels[work_type] }),
    work,
    work_type,
  );
  add(
    "what",
    "urgency",
    t("server.approvalBrief.urgency", { urgency: urgencyLabels[urgency] }),
    work,
    urgency,
  );
  if (estimated_cost !== null)
    add(
      "what",
      "estimated_cost",
      t("server.approvalBrief.estimatedCost", {
        cost: money(item.currency, estimated_cost),
      }),
      work,
    );
  add(
    "what",
    "finish_by",
    t("server.approvalBrief.finishBy", when(finish_by)),
    work,
  );
  add(
    "why",
    "rule_asked",
    t("server.approvalBrief.ruleAsked", when(item.asked_at)),
    [{ kind: "approval", id: item.approval_id, code: null }],
  );
  if (request)
    add("why", "from_request", t("server.approvalBrief.fromRequest"), [
      request,
    ]);
  if (pm) add("why", "from_pm", t("server.approvalBrief.fromPm"), [pm]);
  if (similar.length === 0) return facts;

  const of = similar.length;
  const here = similar.filter((fix) => fix.other_asset === null).length;
  add(
    "similar",
    "similar_work",
    item.asset
      ? here === of
        ? t("server.approvalBrief.listedAllHere", { count: of })
        : here > 0
          ? t("server.approvalBrief.listedSomeHere", { count: of, here })
          : t("server.approvalBrief.listedNoneHere", { count: of })
      : t("server.approvalBrief.listedAtLocation", { count: of }),
    similar.map((fix) => fix.source),
  );
  const timed = similar.flatMap(({ worked_ms, source }) =>
    worked_ms === null ? [] : [{ worked_ms, source }],
  );
  if (timed.length > 0) {
    add(
      "similar",
      "similar_time",
      spread("time", {
        count: timed.length,
        of,
        low: duration(least(timed, (fix) => fix.worked_ms).worked_ms),
        high: duration(least(timed, (fix) => -fix.worked_ms).worked_ms),
      }),
      timed.map((fix) => fix.source),
    );
  }
  const priced = similar.flatMap(({ cost, source }) =>
    cost.total === null ? [] : [{ ...cost, total: Number(cost.total), source }],
  );
  const [first] = priced;
  if (first) {
    const said = spread(
      priced.some((fix) => fix.excludes_labour) ? "costNoLabour" : "cost",
      {
        count: priced.length,
        of,
        low: money(first.currency, least(priced, (fix) => fix.total).total),
        high: money(first.currency, least(priced, (fix) => -fix.total).total),
      },
    );
    add(
      "similar",
      "similar_cost",
      similar.some((fix) => fix.cost.unpriced.length > 0)
        ? `${said} ${t("server.approvalBrief.priceMissing")}`
        : said,
      priced.map((fix) => fix.source),
    );
  }
  return facts;
}

/**
 * All a provider is sent: the work type and the urgency as Hum's own keys, and
 * every other fact there is as how many records back it. No words a person
 * typed, no name, code, id, date, time or amount of money.
 */
export const briefRequest = (
  facts: readonly Fact[],
): Record<string, string | number> =>
  Object.fromEntries(facts.map(({ fact, sent }) => [fact, sent]));

/**
 * The brief from a provider's answer, `{ show: [<fact>] }`: Hum's own lines for
 * the facts it chose, in its order within each part. Null, so no brief, unless
 * it names only facts there are, each once, and at least one for each part
 * that has any.
 */
export function briefFrom(
  answer: unknown,
  facts: readonly Fact[],
): ApprovalBriefLine[] | null {
  if (!isObject(answer) || Object.keys(answer).join() !== "show") return null;
  const { show } = answer;
  if (!Array.isArray(show) || show.length > MAX_BRIEF_LINES) return null;
  const parts = [...new Set(facts.map(({ part }) => part))];
  const lines = parts.flatMap((part) =>
    show.flatMap((pick: unknown) =>
      facts.filter((line) => line.part === part && line.fact === pick),
    ),
  );
  const complete = parts.every((part) =>
    lines.some((line) => line.part === part),
  );
  return complete &&
    lines.length === show.length &&
    new Set(show).size === show.length
    ? lines.map(({ sent: _, ...line }) => line)
    : null;
}

export type BriefResult =
  | ApprovalRefusal
  | {
      item: ApprovalItem;
      answer: ApprovalBrief | ApprovalMoved | { error: "bad_request" };
    };

/**
 * The AI brief for the person deciding (#1492, AI rule 13). The AI only picks
 * which of Hum's facts to show; its picks are kept in memory under exactly what
 * that reader sees, so nobody gets one made from records they can't open. A
 * restart forgets them, and they are picked again.
 */
export function createApprovalBriefs({
  gateway,
  evidence,
  now = Date.now,
  waitMs = WAIT_MS,
}: {
  gateway: Pick<AiGateway, "send">;
  evidence: ApprovalEvidenceReader;
  now?: () => number;
  waitMs?: number;
}) {
  const kept = new Map<string, { show: string[]; written_at: string }>();
  const writing = new Map<string, Promise<void>>();

  /** What this reader sees now, or the answer when Hum would write no brief from it. */
  async function look(
    person: string,
    approval: string,
    facts_version: string,
  ): Promise<{ result: BriefResult } | { seen: SeenApproval; key: string }> {
    const looked = await evidence.look(person, approval);
    if ("error" in looked) return { result: looked };
    const { item } = looked;
    const { ai_on } = "seen" in looked ? looked.seen : looked;
    if (item.state !== "waiting")
      return { result: { item, answer: ai_on ? NOT_WAITING : OFF } };
    if ("moved" in looked) return { result: { item, answer: looked.moved } };
    const { seen } = looked;
    if (item.facts_version !== facts_version) {
      const moved = await evidence.changesSince(seen, facts_version);
      const unknown = { error: "bad_request" } as const;
      return { result: { item, answer: moved ?? unknown } };
    }
    if (!ai_on) return { result: { item, answer: OFF } };
    const { facts, asked_at, asked_by, asset, currency } = item;
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          approval,
          seen.site,
          facts_version,
          { facts, asked_at, asked_by, asset, currency },
          [seen.similar, seen.request, seen.pm],
        ]),
      )
      .digest("hex");
    return { seen, key };
  }

  async function writeFor(seen: SeenApproval, key: string) {
    const facts = factsOf(seen);
    const sent = await gateway.send(
      seen.site,
      APPROVAL_BRIEF,
      briefRequest(facts),
      AbortSignal.timeout(waitMs),
    );
    if (!sent.sent || sent.status < 200 || sent.status > 299) return;
    const lines = briefFrom(sent.body, facts);
    if (!lines) return;
    const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
    if (oldest) kept.delete(oldest);
    kept.set(key, {
      show: lines.map((line) => line.fact),
      written_at: new Date(now()).toISOString(),
    });
  }

  function answerFrom(seen: SeenApproval, key: string): ApprovalBrief {
    const written = kept.get(key);
    const lines = written && briefFrom({ show: written.show }, factsOf(seen));
    if (!written || !lines) return UNWRITTEN;
    return {
      ai_on: true,
      ready: true,
      brief: {
        facts_version: seen.item.facts_version,
        written_at: written.written_at,
        lines,
      },
    };
  }

  return {
    async write(
      person: string,
      approval: string,
      body: unknown,
    ): Promise<BriefResult> {
      if (
        !isObject(body) ||
        Object.keys(body).join() !== "facts_version" ||
        typeof body.facts_version !== "string"
      ) {
        const opened = await evidence.open(person, approval);
        return "error" in opened
          ? opened
          : { item: opened.item, answer: { error: "bad_request" } };
      }
      const { facts_version } = body;
      const asked = await look(person, approval, facts_version);
      if ("result" in asked) return asked.result;
      const { seen, key } = asked;
      if (!kept.has(key)) {
        let job = writing.get(key);
        if (!job) {
          if (writing.size >= MAX_WRITING)
            return { item: seen.item, answer: UNWRITTEN };
          job = writeFor(seen, key).finally(() => writing.delete(key));
          writing.set(key, job);
        }
        await job;
        // Access, the facts, a switch or a decision may have come meanwhile.
        const again = await look(person, approval, facts_version);
        if ("result" in again) return again.result;
        return {
          item: again.seen.item,
          answer: again.key === key ? answerFrom(again.seen, key) : UNWRITTEN,
        };
      }
      return { item: seen.item, answer: answerFrom(seen, key) };
    },
  };
}
export type ApprovalBriefs = ReturnType<typeof createApprovalBriefs>;
