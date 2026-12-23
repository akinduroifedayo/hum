import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { queueGroupKeys } from "../src/work-orders/queue-groups.ts";
import {
  finishWords,
  groupWord,
  rowStateWord,
} from "../src/work-orders/row-words.ts";

describe("the words on a list row (#1345)", () => {
  it("names the groups by when work must finish", () => {
    assert.deepEqual(queueGroupKeys.map(groupWord), [
      "Late",
      "Today",
      "This week",
      "Next week",
      "Later",
    ]);
  });

  it("says how late, what time or which day", () => {
    assert.equal(finishWords({ kind: "late", hours: 0 }), "Just late");
    assert.equal(finishWords({ kind: "late", hours: 14 }), "14 h late");
    assert.equal(finishWords({ kind: "clock", clock: "14:30" }), "14:30");
    const day = { kind: "day", day: "2026-12-08", late: false } as const;
    assert.equal(finishWords({ ...day, far: false }), "Tue 8");
    assert.equal(finishWords({ ...day, far: true }), "Tue 8 Dec");
  });

  it("uses one short word for what a job waits for", () => {
    assert.equal(
      rowStateWord({ tone: "waiting", kind: "checks", count: 3 }),
      "3 checks",
    );
    assert.equal(
      rowStateWord({ tone: "waiting", kind: "check", check: "parts_kitted" }),
      "Parts kit",
    );
    assert.equal(
      rowStateWord({ tone: "waiting", kind: "status", status: "on_hold" }),
      "On hold",
    );
    assert.equal(rowStateWord({ tone: "quiet", kind: "breakIn" }), "Break-in");
  });
});
