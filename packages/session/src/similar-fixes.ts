import {
  amount,
  isObject,
  isUuid,
  list,
  object,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";
import { type WordsBy, wordsByOf } from "./words-by.ts";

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
