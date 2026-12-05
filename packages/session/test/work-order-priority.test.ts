import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { can, roles } from "../src/roles.ts";
import {
  criticalityLevels,
  defaultPriorityTable,
  defaultTargets,
  finishBy,
  parsePriorityChange,
  parsePrioritySetting,
  parsePriorityTable,
  parseTargets,
  priorityLevel,
  priorityOf,
  priorityRuleText,
  targetParts,
  targetProblem,
  targetText,
  urgencies,
  urgencyLabels,
  workOrderCommandAction,
} from "../src/work-order-priority.ts";
import {
  draftOverride,
  draftProblems,
  emptyDraft,
} from "../src/work-orders.ts";

/** WO rule 6's table, read from the spec itself. */
function specTable(): string[][] {
  const spec = readFileSync(
    new URL("../../../specs/hum-v1.md", import.meta.url),
    "utf8",
  );
  const start = spec.indexOf("| Urgency | A | B | C | D |");
  return spec
    .slice(start)
    .split("\n")
    .slice(2, 6)
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

describe("priority from criticality and urgency (WO rule 6)", () => {
  it("gives every cell of the spec table", () => {
    const rows = specTable();
    assert.equal(rows.length, 4);
    rows.forEach(([label = "", ...cells], i) => {
      const urgency = urgencies[i];
      assert.ok(urgency);
      assert.ok(label.startsWith(`${urgencyLabels[urgency]}:`), label);
      criticalityLevels.forEach((level, j) => {
        assert.equal(
          priorityOf(defaultPriorityTable, level, urgency),
          Number(cells[j]),
          `${urgency} ${level}`,
        );
      });
    });
  });

  it("treats an unscored asset and work with no asset as C", () => {
    assert.equal(priorityLevel(null), "C");
    assert.equal(priorityOf(defaultPriorityTable, null, "high"), 2);
    assert.equal(priorityOf(defaultPriorityTable, null, "low"), 4);
    const scored = { safety: 5, production: 2, quality: 1, repairCost: 1 };
    assert.equal(priorityLevel(scored), "A");
    assert.equal(
      priorityLevel({ safety: 2, production: 2, quality: 1, repairCost: 1 }),
      "D",
    );
  });

  it("reads a site's own table", () => {
    const table = {
      ...defaultPriorityTable,
      normal: { A: 1, B: 1, C: 2, D: 2 },
    } as const;
    assert.equal(priorityOf(table, "C", "normal"), 2);
    assert.equal(priorityOf(table, null, "normal"), 2);
  });

  it("says the rule in words", () => {
    assert.equal(
      priorityRuleText("A", "normal", 2),
      "Crit A with Normal urgency gives Priority 2.",
    );
  });
});

describe("target finish", () => {
  it("defaults to 4 hours, 24 hours, 7 days and 30 days", () => {
    assert.deepEqual(
      [1, 2, 3, 4].map((p) => targetText(defaultTargets[p as 1 | 2 | 3 | 4])),
      ["4 hours", "24 hours", "7 days", "30 days"],
    );
    assert.equal(targetText(60), "1 hour");
    assert.equal(targetText(48 * 60), "2 days");
  });

  it("counts from the start", () => {
    const start = "2026-12-03T06:00:00.000Z";
    assert.equal(
      finishBy(start, defaultTargets, 1),
      "2026-12-03T10:00:00.000Z",
    );
    assert.equal(
      finishBy(start, defaultTargets, 3),
      "2026-12-10T06:00:00.000Z",
    );
    assert.equal(
      finishBy(new Date(start), { ...defaultTargets, 2: 6 * 60 }, 2),
      "2026-12-03T12:00:00.000Z",
    );
  });

  it("takes whole hours or days, up to 365 days", () => {
    assert.equal(targetProblem("6", "hours"), null);
    assert.equal(targetProblem("365", "days"), null);
    assert.equal(targetProblem("366", "days"), "too_long");
    for (const bad of ["", "0", "1.5", "-2", "abc"])
      assert.equal(targetProblem(bad, "hours"), "not_whole", bad);
    assert.deepEqual(targetParts(7 * 24 * 60), { value: 7, unit: "days" });
    assert.deepEqual(targetParts(24 * 60), { value: 24, unit: "hours" });
  });
});

describe("a site's priority setting", () => {
  const good = {
    priority_table: defaultPriorityTable,
    targets: { 1: 240, 2: 1440, 3: 10080, 4: 43200 },
    version: 3,
  };

  it("reads a whole table and four targets", () => {
    assert.deepEqual(parsePrioritySetting(JSON.parse(JSON.stringify(good))), {
      ...good,
      targets: defaultTargets,
    });
  });

  it("refuses a table missing an urgency, a level, or a priority", () => {
    const { low: _, ...noLow } = defaultPriorityTable;
    assert.equal(parsePriorityTable(noLow), null);
    assert.equal(
      parsePriorityTable({
        ...defaultPriorityTable,
        high: { A: 1, B: 2, C: 2 },
      }),
      null,
    );
    for (const bad of [0, 5, 1.5, "1", null])
      assert.equal(
        parsePriorityTable({
          ...defaultPriorityTable,
          high: { A: bad, B: 2, C: 2, D: 3 },
        }),
        null,
        String(bad),
      );
    assert.equal(
      parsePriorityTable({ ...defaultPriorityTable, urgent: {} }),
      null,
    );
  });

  it("refuses targets that aren't whole hours up to 365 days", () => {
    assert.equal(parseTargets({ 1: 240, 2: 1440, 3: 10080 }), null);
    for (const bad of [0, -60, 90, 366 * 1440, "240"])
      assert.equal(
        parseTargets({ ...good.targets, 1: bad }),
        null,
        String(bad),
      );
    assert.equal(parsePrioritySetting({ ...good, version: -1 }), null);
  });
});

describe("a Planner's override", () => {
  it("is a Planner's alone", () => {
    assert.equal(workOrderCommandAction.priority, "overridePriority");
    assert.deepEqual(
      roles.filter((r) => can(r, "overridePriority")),
      ["Planner"],
    );
  });

  it("names the priority seen and a different one, with a reason", () => {
    const change = {
      kind: "priority",
      from: 2,
      to: 3,
      reason: "Spare on site",
    };
    assert.deepEqual(parsePriorityChange(change), change);
    assert.equal(parsePriorityChange({ ...change, to: 2 }), null);
    assert.equal(parsePriorityChange({ ...change, to: 5 }), null);
    assert.equal(parsePriorityChange({ ...change, reason: undefined }), null);
    assert.equal(parsePriorityChange({ ...change, extra: 1 }), null);
  });

  it("needs a reason on a new work order only when it differs from Hum's", () => {
    const draft = emptyDraft({
      asset_id: "a",
      title: "Replace drive belt",
      urgency: "normal",
    });
    assert.deepEqual(draftProblems(draft, false, 2), {});
    const changed = { ...draft, priority: 3 as const };
    assert.deepEqual(draftProblems(changed, false, 2), {
      priority_reason: "blank",
    });
    assert.deepEqual(draftProblems({ ...changed, priority: 2 }, false, 2), {});
    assert.equal(draftOverride({ ...changed, priority: 2 }, 2), null);
    assert.deepEqual(
      draftOverride({ ...changed, priority_reason: "Spare on site" }, 2),
      { priority: 3, reason: "Spare on site" },
    );
  });

  it("asks a new work order for an urgency", () => {
    assert.deepEqual(
      draftProblems(emptyDraft({ asset_id: "a", title: "Belt" }), false),
      { urgency: "missing" },
    );
  });
});
