import type { Urgency, WorkType } from "@hum/session";
import type { ApprovalEvidence, EvidenceSource } from "./approval-evidence.ts";

/**
 * One fact in the approver's brief (AI rule 13), with Hum's own values and the
 * records it was read from. None holds words a person typed, advice or a score.
 */
export type BriefLine = { sources: EvidenceSource[] } & (
  | { fact: "work_type"; work_type: WorkType }
  | { fact: "urgency"; urgency: Urgency }
  | { fact: "estimated_cost"; amount: number; currency: string }
  | { fact: "finish_by"; at: string }
  | { fact: "rule_asked"; at: string }
  | { fact: "from_request" }
  | { fact: "from_pm" }
  /** `here`: how many were on this asset, or this place for work with no asset. */
  | { fact: "similar_work"; here: number }
  /** `of`: how many are listed. `sources` holds only those with a time or a price. */
  | { fact: "similar_time"; of: number; least_ms: number; most_ms: number }
  | {
      fact: "similar_cost";
      of: number;
      least: string;
      most: string;
      currency: string;
      excludes_labour: boolean;
      /** Some of these have work or parts with no price, so they cost more than this says. */
      unpriced: boolean;
    }
);
export type BriefFact = BriefLine["fact"];

export interface ApprovalBrief {
  what: BriefLine[];
  why: BriefLine[];
  similar: BriefLine[];
}

const MAX_SHOWN = 6;

const linesIn = ({ what, why, similar }: ApprovalBrief) => [
  ...what,
  ...why,
  ...similar,
];

const least = <T>(items: readonly T[], by: (item: T) => number) =>
  items.reduce((a, b) => (by(b) < by(a) ? b : a));

/** Every fact the brief could hold for this evidence. */
function linesOf({ what, why, similar }: ApprovalEvidence): ApprovalBrief {
  const work = [what.source];
  const from = (kind: EvidenceSource["kind"]) =>
    why.sources.filter((source) => source.kind === kind);
  const lines: ApprovalBrief = {
    what: [
      { fact: "work_type", work_type: what.work_type, sources: work },
      { fact: "urgency", urgency: what.urgency, sources: work },
    ],
    why: [{ fact: "rule_asked", at: why.asked_at, sources: from("approval") }],
    similar: [],
  };
  if (what.estimated_cost !== null)
    lines.what.push({
      fact: "estimated_cost",
      amount: what.estimated_cost,
      currency: what.currency,
      sources: work,
    });
  if (what.finish_by !== null)
    lines.what.push({ fact: "finish_by", at: what.finish_by, sources: work });
  if (from("request").length > 0)
    lines.why.push({ fact: "from_request", sources: from("request") });
  if (from("pm").length > 0)
    lines.why.push({ fact: "from_pm", sources: from("pm") });
  if (similar.length === 0) return lines;

  const of = similar.length;
  lines.similar.push({
    fact: "similar_work",
    here: similar.filter((fix) => fix.other_asset === null).length,
    sources: similar.map((fix) => fix.source),
  });
  const timed = similar.flatMap(({ worked_ms, source }) =>
    worked_ms === null ? [] : [{ worked_ms, source }],
  );
  if (timed.length > 0)
    lines.similar.push({
      fact: "similar_time",
      of,
      least_ms: least(timed, (fix) => fix.worked_ms).worked_ms,
      most_ms: least(timed, (fix) => -fix.worked_ms).worked_ms,
      sources: timed.map((fix) => fix.source),
    });
  const priced = similar.flatMap(({ cost, source }) =>
    cost.total === null ? [] : [{ ...cost, total: cost.total, source }],
  );
  const [first] = priced;
  if (first)
    lines.similar.push({
      fact: "similar_cost",
      of,
      least: least(priced, (fix) => Number(fix.total)).total,
      most: least(priced, (fix) => -Number(fix.total)).total,
      currency: first.currency,
      excludes_labour: priced.some((fix) => fix.excludes_labour),
      unpriced: priced.some((fix) => fix.unpriced.length > 0),
      sources: priced.map((fix) => fix.source),
    });
  return lines;
}

/** The work type and the urgency as Hum's own keys; every other fact as how many records back it. */
export type BriefRequest = Partial<Record<BriefFact, string | number>>;

/**
 * All a provider is sent: which facts there are to choose from. No words a
 * person typed, no name, code, date, time or amount of money.
 */
export function briefRequest(evidence: ApprovalEvidence): BriefRequest {
  const sent: BriefRequest = {};
  for (const line of linesIn(linesOf(evidence)))
    sent[line.fact] =
      line.fact === "work_type"
        ? line.work_type
        : line.fact === "urgency"
          ? line.urgency
          : line.sources.length;
  return sent;
}

/**
 * The brief from a provider's answer, `{ show: BriefFact[] }`: the facts it
 * chose, in its order, with their values taken from `evidence`. Null, so no
 * brief, unless it names only facts there are, each once, and at least one for
 * each part that has any. Pass evidence read after the provider answered.
 */
export function briefFrom(
  answer: unknown,
  evidence: ApprovalEvidence,
): ApprovalBrief | null {
  if (typeof answer !== "object" || answer === null) return null;
  if (Object.keys(answer).join() !== "show") return null;
  const { show } = answer as { show: unknown };
  if (!Array.isArray(show) || show.length > MAX_SHOWN) return null;
  const lines = linesOf(evidence);
  const chosen = (from: BriefLine[]) =>
    show.flatMap((pick) => from.filter((line) => line.fact === pick));
  const brief: ApprovalBrief = {
    what: chosen(lines.what),
    why: chosen(lines.why),
    similar: chosen(lines.similar),
  };
  const shown = linesIn(brief).length;
  const complete =
    brief.what.length > 0 &&
    brief.why.length > 0 &&
    (brief.similar.length > 0 || lines.similar.length === 0);
  return complete && shown === show.length && new Set(show).size === show.length
    ? brief
    : null;
}
