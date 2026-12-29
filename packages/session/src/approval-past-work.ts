import {
  bool,
  list,
  object,
  oneOf,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";
import { parseSimilarFixes, type SimilarFix } from "./similar-fixes.ts";
import { type WordsBy, wordsByOf } from "./words-by.ts";

/** An earlier work order as an approver reads it (#1492). */
export interface PastWorkFix extends SimilarFix {
  /**
   * What it cost, as this reader may see it: everything, or only its parts
   * when `excludes_labour`. Null when nothing was charged to it.
   */
  cost: string | null;
}

/** Similar past fixes on an approval, with what each took and cost. */
export interface ApprovalPastWork {
  currency: string;
  /** Labour and other cost rule 7: each cost is its parts alone. */
  excludes_labour: boolean;
  /** The type of the asset the work is on. Null without an asset or a type. */
  asset_type: string | null;
  fixes: PastWorkFix[];
}

const briefSources = ["title", "description"] as const;

/** One line of the brief. */
export interface ApprovalBriefLine {
  text: string;
  /** Which of the work order's own texts this is, whole. Null for Hum's words. */
  source: (typeof briefSources)[number] | null;
  /** The program that wrote the quoted words (#1475); absent for a person's. */
  by?: WordsBy;
}

/**
 * The approver's brief (AI rule 13). `ai_on` is whether its AI is on at the
 * site. `ready` is false while Hum wouldn't write one.
 */
export type ApprovalBrief =
  | { ai_on: boolean; ready: false; brief: null }
  | {
      ai_on: true;
      ready: true;
      brief: {
        lines: ApprovalBriefLine[];
        written_at: string;
        /** The facts and the past work it was written from, as this person may see them. */
        facts_version: string;
        past: ApprovalPastWork;
      } | null;
    };

export function parseApprovalPastWork(body: unknown): ApprovalPastWork {
  const past = object(body, "past_work");
  const costs = list(past.fixes, "past_work.fixes").map((raw) =>
    strOrNull(object(raw, "past_work.fixes").cost, "past_work.cost"),
  );
  return {
    currency: str(past.currency, "past_work.currency"),
    excludes_labour: bool(past.excludes_labour, "past_work.excludes_labour"),
    asset_type: strOrNull(past.asset_type, "past_work.asset_type"),
    fixes: parseSimilarFixes(past).map((fix, i) => ({
      ...fix,
      cost: costs[i] ?? null,
    })),
  };
}

export function parseApprovalBrief(body: unknown): ApprovalBrief {
  const answer = object(body, "approval_brief");
  const ai_on = bool(answer.ai_on, "approval_brief.ai_on");
  if (!bool(answer.ready, "approval_brief.ready"))
    return answer.brief === null
      ? { ai_on, ready: false, brief: null }
      : unreadable("approval_brief.brief");
  if (!ai_on) return unreadable("approval_brief.ai_on");
  if (answer.brief === null) return { ai_on, ready: true, brief: null };
  const brief = object(answer.brief, "approval_brief.brief");
  return {
    ai_on,
    ready: true,
    brief: {
      lines: list(brief.lines, "approval_brief.lines").map((raw) => {
        const line = object(raw, "approval_brief.lines");
        const by = wordsByOf(line.by);
        return {
          text: str(line.text, "approval_brief.text"),
          source:
            line.source === null
              ? null
              : oneOf(line.source, briefSources, "approval_brief.source"),
          ...(by && { by }),
        };
      }),
      written_at: str(brief.written_at, "approval_brief.written_at"),
      facts_version: str(brief.facts_version, "approval_brief.facts_version"),
      past: parseApprovalPastWork(brief.past),
    },
  };
}
