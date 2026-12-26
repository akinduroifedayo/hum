import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseImportPreview, parseImportReview } from "../src/index.ts";

const date = {
  target: "f1s1c2",
  file: 0,
  sheet: null,
  header_row: 1,
  column: 1,
  rows: 2,
  proposal: { group: "needs_a_look", values: ["day"], reason: "One date." },
};
const answer = {
  id: "a",
  outcome: "proposals",
  why: null,
  review: "a",
  offer: { try_again: false, by_hand: true },
  dates: [date, { ...date, proposal: { group: "cant_place" } }],
};

describe("reading an import review (#1486, #1495)", () => {
  it("reads every outcome", () => {
    assert.deepEqual(parseImportReview(answer), answer);
    for (const [outcome, why] of [
      ["by_hand", "ai_off"],
      ["try_again", "not_answered"],
    ])
      assert.equal(
        parseImportReview({ ...answer, outcome, why, review: null, dates: [] })
          .why,
        why,
      );
  });

  it("refuses an answer that claims more than one order, or anything it doesn't know", () => {
    for (const proposal of [
      { ...date.proposal, values: ["day", "month"] },
      { ...date.proposal, values: [] },
      { ...date.proposal, values: ["week"] },
      { group: "sure", values: ["day"], reason: "x" },
      { group: "needs_a_look", values: ["day"] },
      null,
    ])
      assert.throws(
        () => parseImportReview({ ...answer, dates: [{ ...date, proposal }] }),
        JSON.stringify(proposal),
      );
    for (const over of [
      { review: null },
      { outcome: "by_hand" },
      { outcome: "sure" },
      { dates: null },
    ])
      assert.throws(() => parseImportReview({ ...answer, ...over }));
  });

  it("reads what an import can't bring in yet, and an older answer without it", () => {
    const preview = {
      outcomes: [],
      counts: { new: 0, no_change: 0, skipped: 0, left_out: 0, error: 0 },
      digest: "0",
    };
    assert.equal(parseImportPreview(preview).not_yet, undefined);
    const not_yet = [
      {
        source: "a.csv",
        columns: [{ index: 3, holds: "pm" }],
        parents: { asset: 2 },
      },
    ];
    assert.deepEqual(
      parseImportPreview({ ...preview, not_yet }).not_yet,
      not_yet,
    );
    assert.throws(() =>
      parseImportPreview({
        ...preview,
        not_yet: [{ ...not_yet[0], columns: [{ index: 3, holds: "people" }] }],
      }),
    );
  });
});
