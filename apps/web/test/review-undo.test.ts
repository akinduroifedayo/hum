import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UNDO_MS } from "@hum/session";
import {
  answerDecided,
  decidedHeld,
  decidedLeft,
  decidedText,
  holdDecided,
  startDecided,
  undoDecisionChange,
} from "../src/review-undo.ts";

const entry = { id: "entry-1", site_id: "site-1" };

describe("a late entry decision's Undo on the web (#77)", () => {
  it("says what the decision does", () => {
    assert.equal(
      decidedText({ kind: "accept", asNote: true }, "Pia Planner"),
      "Kept as note · fields unchanged",
    );
    assert.equal(
      decidedText({ kind: "accept", asNote: false }, "Pia Planner"),
      "Accepted · applies as Pia Planner’s change",
    );
    assert.equal(
      decidedText({ kind: "reject", reason: " Scrapped " }, "Pia Planner"),
      "Rejected · Scrapped",
    );
  });

  it("runs 10 seconds, paused while hover or focus holds it, and takes Hum's time", () => {
    const start = startDecided(entry, "change-1", "Rejected · Scrapped", 0);
    assert.equal(decidedLeft(start, 4_000), UNDO_MS - 4_000);
    const held = holdDecided(start, "hover", true, 4_000);
    assert.equal(decidedHeld(held), true);
    assert.equal(decidedLeft(held, 60_000), UNDO_MS - 4_000, "paused");
    const focused = holdDecided(held, "focus", true, 61_000);
    const released = holdDecided(
      holdDecided(focused, "hover", false, 62_000),
      "focus",
      false,
      63_000,
    );
    assert.equal(decidedLeft(released, 64_000), UNDO_MS - 5_000);
    assert.equal(decidedLeft(start, UNDO_MS), 0);
    assert.equal(
      answerDecided(start, { left_ms: 2_000, held: false }, 100)?.left,
      2_000,
    );
    assert.equal(answerDecided(start, "unavailable", 100), null);
    assert.equal(answerDecided(start, "no_answer", 100), start);
    assert.equal(answerDecided(held, "no_answer", 100), null);
  });

  it("undoes only the decision it names", () => {
    assert.deepEqual(
      undoDecisionChange(startDecided(entry, "change-1", "", 0)),
      {
        table: "sync_conflict",
        record_id: "entry-1",
        site_id: "site-1",
        op: "command",
        fields: { kind: "undo", change_id: "change-1" },
        base: {},
      },
    );
  });
});
