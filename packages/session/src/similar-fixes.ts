import { type CloseOutValues, OTHER_KEY } from "./close-out.ts";
import type { DocumentGroup } from "./documents.ts";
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

/** What a claim in the AI lines is about, as Hum counted it. */
export const similarFixFacts = [
  "same_cause",
  "same_remedy",
  "same_part",
  "same_asset",
  "usual_minutes",
] as const;
export type SimilarFixFact = (typeof similarFixFacts)[number];

/** A manual page that names the shared part or remedy, word for word (#1695). */
export interface ManualPage {
  document_id: string;
  version_id: string;
  /** The document's title, as its readers named it. */
  title: string;
  /** The version's number. */
  number: number;
  page: number;
}

/**
 * One sentence of the AI lines with what it rests on (#1695). `same_cause` is
 * what people recorded and `same_remedy` what they tried: neither says that a
 * cause was established.
 */
export interface SimilarFixClaim {
  about: SimilarFixFact;
  text: string;
  /** The listed work orders it was counted from, in the list's order. */
  work_order_ids: string[];
  /** Null when no manual this person may open has such a page, or none was read yet. */
  manual_page: ManualPage | null;
}

/**
 * The one listed work order with the same recorded problem as the open one
 * (#1695), as the list's own order found it. Hum's record, never the AI's, so
 * no AI mark goes on it. It says what was recorded as tried there: one case
 * shows no cause and nothing usual, so it has neither.
 */
export interface SameProblemEvidence {
  work_order_id: string;
  code: string;
  /** Its own words for the problem, remedy and parts, as recorded. */
  problem: string;
  remedy: string | null;
  parts: SimilarFix["parts"];
  /** The page that names one of its parts, or else its remedy. */
  manual_page: (ManualPage & { names: "part" | "remedy" }) | null;
}

/**
 * The AI lines over the list (#1477). `ai_on` is whether this feature's AI is
 * on at the site, whatever the list holds. `ready` is false while Hum wouldn't
 * write any lines: AI is off, or what it would count has nothing in common.
 */
export type SimilarFixSummary =
  | {
      ai_on: boolean;
      ready: false;
      summary: null;
      /** Absent unless exactly one listed work order matches, and with AI off. */
      same_problem?: SameProblemEvidence;
    }
  | {
      ai_on: true;
      ready: true;
      summary: {
        text: string;
        written_at: string;
        /** The sentences of `text`, each with its sources. */
        claims: SimilarFixClaim[];
        /**
         * The listed work orders the sentences count, and so the `all` in "2 of
         * 3": see `countedFixes`.
         */
        counted: string[];
        /** The list it was written from, as this person may see it. */
        fixes: SimilarFix[];
      } | null;
      /** As above. Read it apart from `summary`: it holds while there is none. */
      same_problem?: SameProblemEvidence;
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

/**
 * The reason a person recorded as the problem, or null without a specific one.
 * It is the list entry's key, which outlives a rename and is new for each
 * reason a site adds, so two reasons of one name stay apart. Other names no
 * problem.
 */
export function recordedProblem(
  closeOut: Pick<CloseOutValues, "problem"> | null | undefined,
): string | null {
  const key = closeOut?.problem?.key;
  return key && key !== OTHER_KEY ? key : null;
}

/** What orders an earlier work order in the list. */
export interface FixRank {
  id: string;
  /** On the open work order's own asset, or its place when it has no asset. */
  own: boolean;
  /** `recordedProblem` is the open one's, on the same asset. */
  same_problem: boolean;
  same_type: boolean;
  /** When it was completed, in ms. */
  at: number;
  /** Only a guest's phone can hold work with no completion date. */
  undated?: boolean;
}

/**
 * The order of the list (AI rule 14), which the server's SQL repeats: its own
 * asset, the same recorded problem there, the same work type, then the newest.
 */
export const compareFixes = (a: FixRank, b: FixRank): number =>
  Number(b.own) - Number(a.own) ||
  Number(b.same_problem) - Number(a.same_problem) ||
  Number(a.undated ?? false) - Number(b.undated ?? false) ||
  Number(b.same_type) - Number(a.same_type) ||
  b.at - a.at ||
  b.id.localeCompare(a.id);

/**
 * What the lines over a list count: the work with the open one's recorded
 * problem where any has it, so nothing unrelated passes for a pattern of that
 * problem, and otherwise the whole list. The server and phones both use this.
 */
export function countedFixes<T>(
  fixes: readonly T[],
  sameProblem: (fix: T) => boolean,
): readonly T[] {
  const same = fixes.filter(sameProblem);
  return same.length > 0 ? same : fixes;
}

/**
 * Whether a phone with no signal may show a manual page (#1695): only when the
 * documents it last synced for the work order still have that very version as
 * the one they open, and its whole file is on the phone. Another version is
 * another text, so it never stands in. The AI lines are a separate question,
 * decided by the work they came from: neither answer changes the other.
 */
export function citesHeldPage(
  { document_id, version_id }: Pick<ManualPage, "document_id" | "version_id">,
  synced: readonly {
    documents: readonly Pick<
      DocumentGroup["documents"][number],
      "id" | "newest" | "archived_at"
    >[];
  }[],
  holds: (versionId: string) => boolean,
): boolean {
  return (
    holds(version_id) &&
    synced.some(({ documents }) =>
      documents.some(
        (document) =>
          document.id === document_id &&
          document.newest.id === version_id &&
          document.archived_at === null,
      ),
    )
  );
}

const parseParts = (raw: unknown): SimilarFix["parts"] =>
  list(raw, "similar.parts").map((raw) => {
    const part = object(raw, "similar.parts");
    return {
      name: str(part.name, "similar.parts.name"),
      quantity: amount(part.quantity, "similar.parts.quantity"),
    };
  });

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
      parts: parseParts(fix.parts),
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

function parseCounted(raw: unknown, fixes: SimilarFix[]): string[] {
  const listed = fixes.map(({ id }) => id);
  // A server from before #1695 counted the whole list.
  if (raw === undefined) return listed;
  return list(raw, "similar.counted").map(
    (id) => listed.find((one) => one === id) ?? unreadable("similar.counted"),
  );
}

function parseClaims(raw: unknown, fixes: SimilarFix[]): SimilarFixClaim[] {
  // A server from before #1695 names no sources for each sentence.
  if (raw === undefined) return [];
  const listed = new Set(fixes.map(({ id }) => id));
  return list(raw, "similar.claims").map((raw) => {
    const claim = object(raw, "similar.claims");
    const about = similarFixFacts.find((fact) => fact === claim.about);
    const ids = list(claim.work_order_ids, "similar.claims.work_order_ids").map(
      (id) =>
        isUuid(id) && listed.has(id)
          ? id
          : unreadable("similar.claims.work_order_ids"),
    );
    if (!about || ids.length === 0) return unreadable("similar.claims");
    return {
      about,
      text: str(claim.text, "similar.claims.text"),
      work_order_ids: ids,
      manual_page:
        claim.manual_page === null ? null : parseManualPage(claim.manual_page),
    };
  });
}

function parseManualPage(raw: unknown): ManualPage {
  const found = object(raw, "similar.manual_page");
  const id = (value: unknown) =>
    isUuid(value) ? value : unreadable("similar.manual_page.id");
  const from1 = (value: unknown) =>
    Number.isInteger(value) && Number(value) >= 1
      ? Number(value)
      : unreadable("similar.manual_page.page");
  return {
    document_id: id(found.document_id),
    version_id: id(found.version_id),
    title: str(found.title, "similar.manual_page.title"),
    number: from1(found.number),
    page: from1(found.page),
  };
}

function parseSameProblem(raw: unknown): {
  same_problem?: SameProblemEvidence;
} {
  if (raw === undefined) return {};
  const found = object(raw, "similar.same_problem");
  const page = found.manual_page;
  const names = isObject(page) ? page.names : null;
  return {
    same_problem: {
      work_order_id: isUuid(found.work_order_id)
        ? found.work_order_id
        : unreadable("similar.same_problem.work_order_id"),
      code: str(found.code, "similar.same_problem.code"),
      problem: str(found.problem, "similar.same_problem.problem"),
      remedy: strOrNull(found.remedy, "similar.same_problem.remedy"),
      parts: parseParts(found.parts),
      manual_page:
        page === null
          ? null
          : {
              ...parseManualPage(page),
              names:
                names === "part" || names === "remedy"
                  ? names
                  : unreadable("similar.same_problem.names"),
            },
    },
  };
}

export function parseSimilarFixSummary(body: unknown): SimilarFixSummary {
  const answer = object(body, "similar.summary");
  const ai_on = bool(answer.ai_on, "similar.ai_on");
  const same = parseSameProblem(answer.same_problem);
  if (same.same_problem && !ai_on) return unreadable("similar.same_problem");
  if (!bool(answer.ready, "similar.ready"))
    return answer.summary === null
      ? { ai_on, ready: false, summary: null, ...same }
      : unreadable("similar.summary");
  if (!ai_on) return unreadable("similar.ai_on");
  if (answer.summary === null)
    return { ai_on, ready: true, summary: null, ...same };
  const summary = object(answer.summary, "similar.summary");
  const fixes = parseSimilarFixes(summary);
  return {
    ai_on,
    ready: true,
    summary: {
      text: str(summary.text, "similar.text"),
      written_at: str(summary.written_at, "similar.written_at"),
      claims: parseClaims(summary.claims, fixes),
      counted: parseCounted(summary.counted, fixes),
      fixes,
    },
    ...same,
  };
}
