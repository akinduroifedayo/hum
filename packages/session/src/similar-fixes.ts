import {
  amount,
  bool,
  isObject,
  isUuid,
  list,
  object,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";
import { type WordsBy, wordsByOf } from "./words-by.ts";

/**
 * The AI lines over the list (#1477). `ai_on` is whether this feature's AI is
 * on at the site, whatever the list holds. `ready` is false while Hum wouldn't
 * write any lines: AI is off, or the list holds nothing to sum up.
 */
export type SimilarFixSummary =
  | { ai_on: boolean; ready: false; summary: null }
  | {
      ai_on: true;
      ready: true;
      summary: {
        text: string;
        written_at: string;
        /** The list it was written from, as this person may see it. */
        fixes: SimilarFix[];
      } | null;
    };

/** An earlier work order like the one a person has open, with what fixed it (AI rule 14). */
export interface SimilarFix {
  id: string;
  code: string;
  /** The close-out's problem, or the work order's title when it has none. */
  problem: string;
  /** The program a title shown as the problem still quotes (#1475); absent for a person's words. */
  problem_by?: WordsBy;
  cause: string | null;
  remedy: string | null;
  parts: { name: string; quantity: number }[];
  worked_ms: number;
  completed_at: string;
  /** Set when the work was on another asset of the same type. */
  other_asset: { code: string | null; name: string } | null;
}

export function parseSimilarFixes(body: unknown): SimilarFix[] {
  return list(object(body, "similar").fixes, "similar.fixes").map((raw) => {
    const fix = object(raw, "similar.fixes");
    const other = fix.other_asset;
    const by = wordsByOf(fix.problem_by);
    return {
      id: isUuid(fix.id) ? fix.id : unreadable("similar.id"),
      code: str(fix.code, "similar.code"),
      problem: str(fix.problem, "similar.problem"),
      ...(by ? { problem_by: by } : {}),
      cause: strOrNull(fix.cause, "similar.cause"),
      remedy: strOrNull(fix.remedy, "similar.remedy"),
      parts: list(fix.parts, "similar.parts").map((raw) => {
        const part = object(raw, "similar.parts");
        return {
          name: str(part.name, "similar.parts.name"),
          quantity: amount(part.quantity, "similar.parts.quantity"),
        };
      }),
      worked_ms: amount(fix.worked_ms, "similar.worked_ms"),
      completed_at: str(fix.completed_at, "similar.completed_at"),
      other_asset: isObject(other)
        ? {
            code: strOrNull(other.code, "similar.other_asset.code"),
            name: str(other.name, "similar.other_asset.name"),
          }
        : null,
    };
  });
}

export function parseSimilarFixSummary(body: unknown): SimilarFixSummary {
  const answer = object(body, "similar.summary");
  const ai_on = bool(answer.ai_on, "similar.ai_on");
  if (!bool(answer.ready, "similar.ready"))
    return answer.summary === null
      ? { ai_on, ready: false, summary: null }
      : unreadable("similar.summary");
  if (!ai_on) return unreadable("similar.ai_on");
  if (answer.summary === null) return { ai_on, ready: true, summary: null };
  const summary = object(answer.summary, "similar.summary");
  return {
    ai_on,
    ready: true,
    summary: {
      text: str(summary.text, "similar.text"),
      written_at: str(summary.written_at, "similar.written_at"),
      fixes: parseSimilarFixes(summary),
    },
  };
}
