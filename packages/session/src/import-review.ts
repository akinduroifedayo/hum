import type { ImportError, ImportSet } from "./import.ts";
import {
  type ImportProposalOf,
  type ImportProposalOffer,
  importByHandReasons,
  importTryAgainReasons,
  parseImportProposalOffer,
} from "./import-proposals.ts";
import type { DateOrder } from "./import-values.ts";
import {
  amount,
  list,
  object,
  oneOf,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";

/**
 * `POST /api/sites/:siteId/imports/review`: the files as an import takes them,
 * once every column has an answer. Hum finds the questions itself: which way
 * round the dates of a column are, where they can be read two ways.
 */
export interface ImportReviewRequest extends ImportSet {
  /** Made on the client, so a request sent twice asks the AI once. */
  id: string;
}

/** What the AI said about one column of dates. A person still picks the order. */
export interface ImportDateProposal {
  /** The column by its place in the request's files, as `f1s2c3`. */
  target: string;
  /** The file's place in the request, from 0. */
  file: number;
  sheet: string | null;
  header_row: number;
  /** The column's place in the sheet, from 0. */
  column: number;
  /** How many rows hold a date that can be read two ways. */
  rows: number;
  proposal: ImportProposalOf<DateOrder>;
}

export type ImportReviewAnswer = {
  id: string;
  offer: ImportProposalOffer;
} & (
  | {
      outcome: "proposals";
      why: null;
      /** Sent with the preview and the import, beside what the person did. */
      review: string;
      dates: ImportDateProposal[];
    }
  | {
      outcome: "by_hand";
      why: (typeof importByHandReasons)[number];
      review: null;
      dates: [];
    }
  | {
      outcome: "try_again";
      why: (typeof importTryAgainReasons)[number];
      review: null;
      dates: [];
    }
);

export type ImportReviewRefusal = Extract<
  ImportError,
  {
    error: "bad_request" | "not_found" | "role_refused" | "file" | "id_taken";
  }
> & { offer: ImportProposalOffer };

/** What a person did with a proposal they were shown. */
export const importVerdicts = ["accept", "edit", "reject"] as const;
export type ImportVerdictWord = (typeof importVerdicts)[number];

/**
 * A preview and an import take it as `review`. What was decided is in the
 * mapping's own rules, and Hum checks that both say the same.
 */
export interface ImportReviewed {
  id: string;
  /** `target` as the answer had it. */
  verdicts: { target: string; verdict: ImportVerdictWord }[];
}

export interface ImportReviewRead {
  id: string;
  offer: ImportProposalOffer;
  outcome: ImportReviewAnswer["outcome"];
  why: ImportReviewAnswer["why"];
  review: string | null;
  dates: ImportDateProposal[];
}

function dateOf(value: unknown): ImportDateProposal {
  const date = object(value, "date");
  const { group, values, reason } = object(date.proposal, "date.proposal");
  const orders = group === "needs_a_look" ? list(values, "date.values") : [];
  if (group === "needs_a_look" ? orders.length !== 1 : group !== "cant_place")
    return unreadable("date.proposal");
  return {
    target: str(date.target, "date.target"),
    file: amount(date.file, "date.file"),
    sheet: strOrNull(date.sheet, "date.sheet"),
    header_row: amount(date.header_row, "date.header_row"),
    column: amount(date.column, "date.column"),
    rows: amount(date.rows, "date.rows"),
    proposal:
      group === "needs_a_look"
        ? {
            group,
            values: orders.map((order) =>
              oneOf(["day", "month"] as const, order, "date.order"),
            ),
            reason: str(reason, "date.reason"),
          }
        : { group: "cant_place" },
  };
}

export function parseImportReview(body: unknown): ImportReviewRead {
  const answer = object(body, "answer");
  const outcome = oneOf(
    ["proposals", "by_hand", "try_again"] as const,
    answer.outcome,
    "outcome",
  );
  const review = strOrNull(answer.review, "review");
  if ((outcome === "proposals") !== (review !== null))
    return unreadable("review");
  return {
    id: str(answer.id, "id"),
    offer: parseImportProposalOffer(answer.offer),
    outcome,
    why:
      outcome === "proposals"
        ? null
        : oneOf(
            outcome === "by_hand" ? importByHandReasons : importTryAgainReasons,
            answer.why,
            "why",
          ),
    review,
    dates: list(answer.dates, "dates").map(dateOf),
  };
}
