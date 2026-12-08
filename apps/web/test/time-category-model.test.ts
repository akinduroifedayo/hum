import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCostApi } from "../src/cost-api.ts";
import {
  categoryCorrection,
  currentEntry,
  refreshesEntry,
  timeEntryRows,
} from "../src/time-category-model.ts";

const TIME = "00000000-0000-4000-8000-0000000000a1";
const COST = "00000000-0000-4000-8000-0000000000b1";
const NEWER = "00000000-0000-4000-8000-0000000000b2";

const stopped = {
  person_id: "00000000-0000-4000-8000-000000000001",
  person_name: "Marco Vélez",
  started_at: "2026-12-07T14:00:00.000Z",
  ended_at: "2026-12-07T16:30:00.000Z",
  manual: false,
  ms: 9_000_000,
  time_id: TIME,
  cost_id: COST,
  category: { key: "overtime", name: "Overtime", multiplier: "1.5" },
  corrections: [],
};

const labour = {
  currency: "USD",
  total_ms: 9_000_000,
  total_cost: "112.50",
  excludes_labour: false,
  lines: [
    { ...stopped, rate: "30.00", cost: "112.50" },
    // A running timer has no time or cost row yet.
    {
      ...stopped,
      ended_at: null,
      time_id: null,
      cost_id: null,
      category: null,
    },
    // Time from before categories has nothing to correct.
    {
      ...stopped,
      time_id: "00000000-0000-4000-8000-0000000000a2",
      cost_id: "00000000-0000-4000-8000-0000000000b3",
      category: null,
    },
  ],
};

describe("time category correction (rule 8)", () => {
  it("offers stopped entries with a category, without labour money", () => {
    const rows = timeEntryRows(labour);
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0] ?? {}).sort(), [
      "category",
      "categoryKey",
      "corrections",
      "costId",
      "duration",
      "personName",
      "timeId",
    ]);
    assert.equal(rows[0]?.costId, COST);
    assert.equal(rows[0]?.category, "Overtime × 1.5");
  });

  it("replaces the cost row the person saw, with a trimmed reason", () => {
    const [row] = timeEntryRows(labour);
    assert.ok(row);
    assert.deepEqual(
      categoryCorrection(row, "normal", "  Logged as overtime by mistake "),
      {
        category: "normal",
        reason: "Logged as overtime by mistake",
        replaces: COST,
      },
    );
    assert.equal(categoryCorrection(row, "normal", "   "), null);
  });

  it("treats an entry whose cost row moved on as stale", () => {
    const [row] = timeEntryRows(labour);
    assert.ok(row);
    assert.equal(currentEntry([row], row), row);
    assert.equal(currentEntry([{ ...row, costId: NEWER }], row), null);
    assert.equal(refreshesEntry("time_category_changed"), true);
    assert.equal(refreshesEntry("no_connection"), false);
  });

  it("posts the correction and reads the typed conflict", async () => {
    const sent: unknown[] = [];
    const api = createCostApi(async (url, init) => {
      sent.push({
        url,
        method: init?.method,
        body: JSON.parse(String(init?.body)),
      });
      return sent.length === 1
        ? Response.json(labour)
        : Response.json({ error: "time_category_changed" }, { status: 409 });
    });
    const input = {
      category: "normal",
      reason: "Wrong category",
      replaces: COST,
    };
    const saved = await api.correctTimeCategory(TIME, input);
    assert.equal(saved.ok, true);
    assert.deepEqual(await api.correctTimeCategory(TIME, input), {
      ok: false,
      error: { error: "time_category_changed" },
    });
    assert.deepEqual(sent[0], {
      url: `/api/work-order-time/${TIME}/category`,
      method: "POST",
      body: input,
    });
  });
});
