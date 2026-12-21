import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseWorkOrderLabour, type TimeCategory } from "@hum/session";
import {
  choicesFor,
  correctedFrom,
  currentEntry,
  durationParts,
  timeEntries as entriesOf,
  mayCorrectTime,
  type TimeEntry,
  timeCorrectionBody,
} from "../src/cost/time-entries.ts";

/** The labour read as the cost client parses it, then projected for Time. */
const timeEntries = (body: Record<string, unknown> | null) => {
  const labour =
    body &&
    parseWorkOrderLabour({
      currency: "GBP",
      total_ms: 0,
      excludes_labour: true,
      ...body,
    });
  return labour ? entriesOf(labour) : null;
};

const COST = "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const NEWER = "7a2d3b9f-4c5e-4f60-9bac-1d2e3f4a5b6c";

const line = (over: Record<string, unknown> = {}) => ({
  person_id: "p1",
  person_name: "Sam Kim",
  started_at: "2026-12-08T08:00:00Z",
  ended_at: "2026-12-08T10:05:00Z",
  manual: false,
  ms: 7_500_000,
  time_id: "t1",
  cost_id: COST,
  category: { key: "normal", name: "Normal", multiplier: "1" },
  corrections: [],
  ...over,
});

const category = (
  key: string,
  retired_at: string | null = null,
): TimeCategory =>
  ({ key, name: key, multiplier: "1", retired_at }) as TimeCategory;

const CATEGORIES = [
  category("normal"),
  category("overtime"),
  category("travel"),
  category("old", "2026-01-01T00:00:00Z"),
];

test("keeps hours and categories and strips money even when labour is shown", () => {
  const rows = timeEntries({
    currency: "GBP",
    total_ms: 7_500_000,
    total_cost: "80.00",
    excludes_labour: false,
    lines: [line({ rate: "32.00", cost: "80.00", no_rate: true })],
  });
  assert.deepEqual(rows, [
    {
      timeId: "t1",
      costId: COST,
      personName: "Sam Kim",
      ms: 7_500_000,
      categoryKey: "normal",
      categoryName: "Normal",
      multiplier: "1",
      corrections: [],
    },
  ]);
  const text = JSON.stringify(rows);
  for (const money of ["80.00", "32.00", "GBP", "rate", 'cost"', "no_rate"])
    assert.equal(text.includes(money), false, money);
});

test("keeps correction history as words only", () => {
  const rows = timeEntries({
    lines: [
      line({
        corrections: [
          {
            id: "c1",
            from_category: "Normal",
            from_category_key: "normal",
            to_category: "Overtime",
            reason: "Stayed late",
            by_name: "Sam Kim",
            at: "2026-12-08T11:00:00Z",
            cost: "120.00",
          },
        ],
      }),
    ],
  });
  assert.deepEqual(rows?.[0]?.corrections, [
    {
      id: "c1",
      from: "Normal",
      to: "Overtime",
      reason: "Stayed late",
      byName: "Sam Kim",
      at: "2026-12-08T11:00:00Z",
    },
  ]);
});

test("keeps a correction's original multiplier and cost only when the server sent both (rule 7)", () => {
  const correction = {
    id: "c1",
    from_category: "Overtime",
    from_category_key: "overtime",
    to_category: "Normal",
    reason: "Booked wrong",
    by_name: "Sam Kim",
    at: "2026-12-08T11:00:00Z",
  };
  const read = (extra: Record<string, unknown>) =>
    timeEntries({
      lines: [line({ corrections: [{ ...correction, ...extra }] })],
    })?.[0]?.corrections[0];
  const shown = read({ from_multiplier: "1.50", from_cost: "120.00" });
  assert.equal(shown?.fromMultiplier, "1.50");
  assert.equal(shown?.fromCost, "120.00");
  assert.deepEqual(shown && correctedFrom(shown), {
    category: "Overtime ×1.50",
    amount: "120.00",
  });
  const noRate = read({ from_multiplier: "1.50", from_cost: null });
  assert.deepEqual(noRate && correctedFrom(noRate), {
    category: "Overtime ×1.50",
    amount: null,
  });
  for (const extra of [{}, { from_multiplier: "1.50", from_cost: "lots" }]) {
    const hidden = read(extra);
    assert.equal(hidden && "fromCost" in hidden, false);
    assert.deepEqual(hidden && correctedFrom(hidden), {
      category: "Overtime",
      amount: null,
    });
  }
  const normal = read({ from_multiplier: "1.00", from_cost: "80.00" });
  assert.deepEqual(normal && correctedFrom(normal), {
    category: "Overtime",
    amount: "80.00",
  });
});

test("leaves out running timers and entries without a category", () => {
  const rows = timeEntries({
    lines: [
      line({ ended_at: null, time_id: null, cost_id: null }),
      line({ time_id: "t2", category: null }),
      line({ time_id: "t3" }),
    ],
  });
  assert.deepEqual(
    rows?.map((r) => r.timeId),
    ["t3"],
  );
});

test("fails closed on a malformed answer", () => {
  assert.equal(timeEntries(null), null);
  assert.equal(timeEntries({ lines: "no" }), null);
  assert.equal(timeEntries({ lines: [line({ ms: -1 })] }), null);
  assert.equal(
    timeEntries({ lines: [line({ corrections: [{ id: "c1" }] })] }),
    null,
  );
});

const entry = (timeEntries({ lines: [line()] }) as TimeEntry[])[0] as TimeEntry;

test("offers correction only with permission, online and before Close", () => {
  const base = {
    may: true,
    online: true,
    locked: false,
    categories: CATEGORIES,
    entry,
  };
  assert.equal(mayCorrectTime(base), true);
  assert.equal(mayCorrectTime({ ...base, may: false }), false);
  assert.equal(mayCorrectTime({ ...base, online: false }), false);
  assert.equal(mayCorrectTime({ ...base, locked: true }), false);
  assert.equal(
    mayCorrectTime({ ...base, categories: [category("normal")] }),
    false,
  );
});

test("choices are live categories other than the current one", () => {
  assert.deepEqual(
    choicesFor(CATEGORIES, entry).map((c) => c.key),
    ["overtime", "travel"],
  );
});

test("payload replaces exactly the row on screen and needs a reason", () => {
  assert.deepEqual(timeCorrectionBody(entry, "overtime", "  Stayed late "), {
    category: "overtime",
    reason: "Stayed late",
    replaces: COST,
  });
  assert.equal(timeCorrectionBody(entry, "overtime", "   "), null);
  assert.equal(timeCorrectionBody(entry, "overtime", "x".repeat(501)), null);
  assert.equal(
    timeCorrectionBody({ ...entry, costId: "not-a-uuid" }, "overtime", "r"),
    null,
  );
});

test("never retargets a draft onto a newer row", () => {
  assert.equal(currentEntry([entry], entry), entry);
  assert.equal(currentEntry([{ ...entry, costId: NEWER }], entry), null);
  assert.equal(currentEntry([], entry), null);
  assert.equal(currentEntry(null, entry), null);
});

test("duration in hours and minutes", () => {
  assert.deepEqual(durationParts(7_500_000), { hours: 2, minutes: 5 });
  assert.deepEqual(durationParts(0), { hours: 0, minutes: 0 });
});

test("cost and time row titles use the row title type (#652)", () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");
  // 16pt / 600 on iOS and Android (`row-title` in @hum/tokens nativeType).
  assert.match(
    read("../src/cost/TimeEntries.tsx"),
    /<HumText\s+type="row-title"[^>]*>\s*\{entry\.personName\}/,
  );
  assert.match(
    read("../src/cost/AssetCostRollup.tsx"),
    /<HumText type="row-title" color=\{colors\.textPrimary\}>\s*\{title\}/,
  );
  assert.match(
    read("../src/cost/CostReadout.tsx"),
    /<HumText type="row-title" color=\{colors\.textPrimary\}>\s*\{line\.title\}/,
  );
});
