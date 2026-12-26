import assert from "node:assert/strict";
import type { ImportMapping, ImportTable } from "@hum/session";
import type { ImportAiFile } from "../src/import-ai-input.ts";
import type {
  ImportDecision,
  ImportQuestion,
  ImportVerdict,
} from "../src/import-ai-proposals.ts";
import {
  type ImportConversion,
  ImportReview,
  type ImportReviewSheet,
} from "../src/import-ai-review.ts";

export function table(headers: string[], ...cells: string[][]): ImportTable {
  return {
    headers,
    header_row: 1,
    rows: cells.map((row, index) => ({ row: index + 2, cells: row })),
  };
}

export function asked<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined);
  return value;
}

export function open(
  files: readonly ImportAiFile[],
  ...sheets: ImportReviewSheet[]
): ImportReview {
  const review = ImportReview.open(files, sheets);
  assert.ok(review instanceof ImportReview, JSON.stringify(review));
  return review;
}

export function question(review: ImportReview, id: string): ImportQuestion {
  return asked(review.questions.find((q) => q.id === id));
}

export const claim = (target: string, value: string, reason = "It fits.") => ({
  target,
  values: [value],
  reason,
});

/** The packets of a request, each checked to be an object of texts and lists of texts. */
export function packets(
  columns: readonly string[],
): Record<string, string | string[]>[] {
  return columns.map((text) => {
    const packet: unknown = JSON.parse(text);
    assert.ok(typeof packet === "object" && packet !== null);
    return Object.fromEntries(
      Object.entries(packet).map(([key, value]: [string, unknown]) => {
        if (typeof value === "string") return [key, value];
        assert.ok(Array.isArray(value));
        return [
          key,
          value.map((item: unknown) => {
            assert.ok(typeof item === "string");
            return item;
          }),
        ];
      }),
    );
  });
}

export const sent = (
  review: ImportReview,
  questions: readonly ImportQuestion[] = review.questions,
) => packets(review.input(questions)?.data.columns ?? []);

export function read(review: ImportReview, ...proposals: unknown[]) {
  return asked(review.read(review.questions, { proposals })).proposals;
}

export const outcomes = (review: ImportReview, ...proposals: unknown[]) =>
  Object.fromEntries(
    read(review, ...proposals).map((p) => [
      p.target,
      p.group === "needs_a_look" ? p.option : p.why,
    ]),
  );

/** A person's decision on what the AI proposed for `target`, or by hand when it proposed nothing. */
export function decide(
  review: ImportReview,
  target: string,
  verdict: ImportVerdict,
  proposed?: string,
): ImportDecision {
  const proposal =
    proposed === undefined
      ? null
      : asked(
          read(review, claim(target, proposed)).find(
            (p) => p.target === target,
          ),
        );
  const decision = review.decide(question(review, target), proposal, verdict);
  assert.ok(!("refused" in decision), JSON.stringify(decision));
  return decision;
}

export function converted(conversion: ImportConversion) {
  assert.equal(conversion.outcome, "converted", JSON.stringify(conversion));
  assert.ok(conversion.outcome === "converted");
  return conversion;
}

export const mappingOf = (
  conversion: ImportConversion,
  at = 0,
): ImportMapping => {
  const sheet = asked(converted(conversion).sheets[at]);
  assert.ok(sheet.runs === "alone");
  return asked(sheet.mapping);
};
