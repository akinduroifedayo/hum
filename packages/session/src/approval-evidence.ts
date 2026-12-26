import {
  bool,
  list,
  object,
  oneOf,
  SessionViewError,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";
import { parseSimilarFixes, type SimilarFix } from "./similar-fixes.ts";

/** A record a fact was read from, for the reader to open. */
export interface EvidenceSource {
  kind: "work_order" | "approval" | "request" | "pm";
  id: string;
  code: string | null;
}

const unpricedKinds = ["labour", "parts"] as const;

/**
 * What an earlier work order cost, in the kinds this reader may see. An amount
 * is null when nothing priced is on record, which isn't the same as costing 0.
 */
export interface EvidenceCost {
  currency: string;
  total: string | null;
  /** Labour and other cost rule 7: `total` leaves labour out, and `labour` is absent. */
  excludes_labour: boolean;
  labour?: string | null;
  parts: string | null;
  services: string | null;
  other: string | null;
  /** Kinds with time or parts on record that have no price, so `total` is too low. */
  unpriced: (typeof unpricedKinds)[number][];
}

export interface SimilarWork extends Omit<SimilarFix, "worked_ms"> {
  /** Null when no finished time is on record. */
  worked_ms: number | null;
  cost: EvidenceCost;
  source: EvidenceSource;
}

/** Similar past work for whoever may open the approval (#1492). Hum's records only, never AI. */
export interface ApprovalEvidence {
  approval_id: string;
  /** The approval item's own, for the facts this was read beside. */
  facts_version: string;
  similar: SimilarWork[];
  /** Whether the brief's AI is on at the site, whatever the approval holds. */
  ai_on: boolean;
}

/** Every fact a brief can hold, under the part of the brief it belongs to. */
export const approvalBriefFacts = {
  what: ["work_type", "urgency", "estimated_cost", "finish_by"],
  why: ["rule_asked", "from_request", "from_pm"],
  similar: ["similar_work", "similar_time", "similar_cost"],
} as const;
export type ApprovalBriefPart = keyof typeof approvalBriefFacts;
export type ApprovalBriefFact =
  (typeof approvalBriefFacts)[ApprovalBriefPart][number];

export const MAX_BRIEF_LINES = 6;

export interface ApprovalBriefLine {
  part: ApprovalBriefPart;
  fact: ApprovalBriefFact;
  /** Hum's own sentence, in the reader's language. */
  text: string;
  sources: EvidenceSource[];
}

/**
 * The AI brief over the evidence (AI rule 13). `ai_on` is whether its AI is on
 * at the site. `ready` is false while Hum wouldn't write one: AI is off, or the
 * approval no longer waits. `brief` is null when none could be written.
 */
export type ApprovalBrief =
  | { ai_on: boolean; ready: false; brief: null }
  | {
      ai_on: true;
      ready: true;
      brief: {
        facts_version: string;
        written_at: string;
        lines: ApprovalBriefLine[];
      } | null;
    };

const text = (value: unknown, path: string) =>
  str(value, path).trim() === "" ? unreadable(path) : str(value, path);

function moneyOrNull(value: unknown, path: string): string | null {
  const amount = strOrNull(value, path);
  return amount === null || /^-?\d+\.\d{2}$/.test(amount)
    ? amount
    : unreadable(path);
}

function timestamp(value: unknown, path: string): string {
  const at = str(value, path);
  return Number.isNaN(Date.parse(at)) ? unreadable(path) : at;
}

function sourceOf(value: unknown): EvidenceSource {
  const source = object(value, "source");
  return {
    kind: oneOf(
      source.kind,
      ["work_order", "approval", "request", "pm"],
      "source.kind",
    ),
    id: text(source.id, "source.id"),
    code: strOrNull(source.code, "source.code"),
  };
}

function costOf(value: unknown): EvidenceCost {
  const cost = object(value, "cost");
  const excludes_labour = bool(cost.excludes_labour, "cost.excludes_labour");
  if (excludes_labour === "labour" in cost) return unreadable("cost.labour");
  const kinds = {
    ...(!excludes_labour && {
      labour: moneyOrNull(cost.labour, "cost.labour"),
    }),
    parts: moneyOrNull(cost.parts, "cost.parts"),
    services: moneyOrNull(cost.services, "cost.services"),
    other: moneyOrNull(cost.other, "cost.other"),
  };
  const total = moneyOrNull(cost.total, "cost.total");
  if ((total === null) !== Object.values(kinds).every((kind) => kind === null))
    return unreadable("cost.total");
  const unpriced = list(cost.unpriced, "cost.unpriced").map((kind) =>
    oneOf(kind, unpricedKinds, "cost.unpriced"),
  );
  if (excludes_labour && unpriced.includes("labour"))
    return unreadable("cost.unpriced");
  return {
    currency: text(cost.currency, "cost.currency"),
    total,
    excludes_labour,
    ...kinds,
    unpriced,
  };
}

function similarWorkOf(value: unknown): SimilarWork {
  const work = object(value, "similar");
  const timed = work.worked_ms !== null;
  const [fix] = parseSimilarFixes({
    fixes: [{ ...work, worked_ms: timed ? work.worked_ms : 0 }],
  });
  const source = sourceOf(work.source);
  if (!fix || (timed && fix.worked_ms <= 0) || source.id !== fix.id)
    return unreadable("similar");
  return {
    ...fix,
    worked_ms: timed ? fix.worked_ms : null,
    cost: costOf(work.cost),
    source,
  };
}

export function parseApprovalEvidence(body: unknown): ApprovalEvidence {
  const evidence = object(body, "approval_evidence");
  return {
    approval_id: text(evidence.approval_id, "approval_id"),
    facts_version: text(evidence.facts_version, "facts_version"),
    similar: list(evidence.similar, "similar").map(similarWorkOf),
    ai_on: bool(evidence.ai_on, "ai_on"),
  };
}

const parts = ["what", "why", "similar"] as const;

function lineOf(value: unknown): ApprovalBriefLine {
  const line = object(value, "line");
  const part = oneOf(line.part, parts, "line.part");
  const sources = list(line.sources, "line.sources").map(sourceOf);
  if (sources.length === 0) return unreadable("line.sources");
  return {
    part,
    fact: oneOf<ApprovalBriefFact>(
      line.fact,
      approvalBriefFacts[part],
      "line.fact",
    ),
    text: text(line.text, "line.text"),
    sources,
  };
}

function linesOf(value: unknown): ApprovalBriefLine[] {
  const lines = list(value, "lines").map(lineOf);
  const order = lines.map((line) => parts.indexOf(line.part));
  const whole =
    lines.length <= MAX_BRIEF_LINES &&
    new Set(lines.map((line) => line.fact)).size === lines.length &&
    order.every((at, i) => i === 0 || at >= (order[i - 1] ?? 0)) &&
    ["what", "why"].every((part) => lines.some((line) => line.part === part));
  return whole ? lines : unreadable("lines");
}

export function parseApprovalBrief(body: unknown): ApprovalBrief {
  const answer = object(body, "approval_brief");
  const ai_on = bool(answer.ai_on, "ai_on");
  if (!bool(answer.ready, "ready")) {
    if (answer.brief !== null) return unreadable("brief");
    return { ai_on, ready: false, brief: null };
  }
  if (!ai_on)
    throw new SessionViewError("a brief can't be ready while its AI is off");
  if (answer.brief === null) return { ai_on, ready: true, brief: null };
  const brief = object(answer.brief, "brief");
  return {
    ai_on,
    ready: true,
    brief: {
      facts_version: text(brief.facts_version, "brief.facts_version"),
      written_at: timestamp(brief.written_at, "brief.written_at"),
      lines: linesOf(brief.lines),
    },
  };
}
