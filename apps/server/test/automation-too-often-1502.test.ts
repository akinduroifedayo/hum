import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { type AutomationRuleInput, RULE_RUNS_AN_HOUR } from "@hum/session";
import { tooOften } from "../src/automation-busiest-hour.ts";
import { automationSteps } from "./automation-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** The preview's warning that Hum would have paused the rule (#1502, Automation rules 8 and 9). */

const HOUR = 3_600_000;
const ZONE = "America/Chicago";
const at = (iso: string) => new Date(iso).getTime();
/** `n` times, `step` ms apart, the last at `end`. */
const upTo = (end: number, n: number, step = 1_000) =>
  Array.from({ length: n }, (_, i) => new Date(end - i * step));
const NOON = at("2026-12-12T18:00:00Z");

describe("the busiest hour", () => {
  test("100 in an hour say nothing, and 101 warn", () => {
    assert.equal(RULE_RUNS_AN_HOUR, 100);
    assert.equal(tooOften([], ZONE), undefined);
    assert.equal(tooOften(upTo(NOON, 100), ZONE), undefined);
    assert.deepEqual(tooOften(upTo(NOON, 101), ZONE), {
      matches: 101,
      day: "2026-12-12",
    });
  });

  test("two matches exactly an hour apart are in no one hour, and a millisecond less is", () => {
    const first = new Date(NOON - HOUR);
    assert.equal(tooOften([first, ...upTo(NOON, 100, 0)], ZONE), undefined);
    assert.equal(
      tooOften([new Date(+first + 1), ...upTo(NOON, 100, 0)], ZONE)?.matches,
      101,
    );
  });

  test("the hour rolls over the clock's, and counts the most in any", () => {
    // 60 before 12:00 and 70 after it, with a quieter spell long before.
    const times = [
      ...upTo(NOON - 1, 60),
      ...upTo(NOON + 70_000, 70),
      ...upTo(NOON - 9 * HOUR, 105),
    ];
    assert.deepEqual(tooOften(times, ZONE), {
      matches: 130,
      day: "2026-12-12",
    });
  });

  test("unsorted and equal times count alike", () => {
    const times = [...upTo(NOON, 60, 0), ...upTo(NOON - 60_000, 60, 7)];
    const mixed = times.map((_, i) => times[(i * 37) % times.length] as Date);
    assert.deepEqual(tooOften(mixed, ZONE), {
      matches: 120,
      day: "2026-12-12",
    });
  });

  test("an hour across midnight has the day of its last match, at the site", () => {
    // Midnight in Chicago, which is 06:00 the same day in UTC.
    const midnight = at("2026-12-12T06:00:00Z");
    const spell = upTo(midnight + 30_000, 110);
    assert.equal(tooOften(spell, ZONE)?.day, "2026-12-12");
    assert.equal(
      tooOften(upTo(midnight - 1, 110), ZONE)?.day,
      "2026-12-11",
      "not the day in UTC",
    );
  });

  test("a clock change makes no hour longer or shorter", () => {
    // 01:30 comes twice on 1 Nov 2026 in Chicago, an hour apart.
    const once = at("2026-11-01T06:30:00Z");
    const twice = [...upTo(once, 60, 0), ...upTo(once + HOUR, 60, 0)];
    assert.equal(tooOften(twice, ZONE), undefined);
    // 01:59 and 03:01 are two minutes apart on 8 Mar 2026.
    const jump = at("2026-03-08T08:00:00Z");
    const across = [
      ...upTo(jump - 60_000, 60, 0),
      ...upTo(jump + 60_000, 60, 0),
    ];
    assert.deepEqual(tooOften(across, ZONE), {
      matches: 120,
      day: "2026-03-08",
    });
  });

  test("of two hours as busy, the newest is named", () => {
    const older = upTo(at("2026-12-10T18:00:00Z"), 120);
    const newer = upTo(NOON, 120);
    for (const times of [
      [...older, ...newer],
      [...newer, ...older],
    ])
      assert.deepEqual(tooOften(times, ZONE), {
        matches: 120,
        day: "2026-12-12",
      });
    assert.equal(
      tooOften([...upTo(+(older[0] ?? 0), 121), ...newer], ZONE)?.day,
      "2026-12-10",
      "a busier one wins",
    );
  });
});

describe("the preview and the engine", () => {
  let h: SyncHarness;
  before(async () => {
    h = await startSyncHarness();
  });
  after(() => h?.close());

  test("the same matches that warn make the engine pause the rule, and one fewer does neither", async () => {
    const steps = automationSteps(h.appPool, h.pool);
    const planner = await h.person("Sample Planner");
    const { id: site } = await h.createSite(
      "Example Busy Plant",
      [planner],
      ["Planner"],
    );
    const make = (table: string, values: Record<string, unknown>) =>
      withActor(
        h.appPool,
        h.admin,
        async (tx) => (await createRecord(tx, table, values)).id,
      );
    const line = await make("location", { site_id: site, name: "Line 3" });
    const fan = await make("asset", {
      site_id: site,
      name: "Cooling fan",
      location_id: line,
    });
    const rule: AutomationRuleInput = {
      name: "Any change",
      event: "asset_changed",
      conditions: [],
      actions: [{ kind: "notify", people: [planner], roles: [], crews: [] }],
    };
    const id = await steps.addOn(planner, site, rule);
    const change = async (n: number) => {
      for (let i = 0; i < n; i++)
        await withActor(h.appPool, planner, (tx) =>
          updateRecord(tx, "asset", fan, { make: `Norvane ${i} of ${n}` }),
        );
    };
    const both = async () => {
      const { rows } = await h.pool.query<{ id: string }>(
        "SELECT id FROM hum_event WHERE site_id = $1 AND kind = 'asset_changed' ORDER BY created_at",
        [site],
      );
      await steps.deliver(rows.map((row) => row.id));
      const preview = await steps.service.preview(planner, site, {
        id,
        ...rule,
      });
      assert.ok("matches" in preview, JSON.stringify(preview));
      const [now] = await steps.rules(planner, site);
      return {
        matches: preview.matches.length,
        warns: preview.too_often?.matches ?? null,
        state: now?.state.kind,
      };
    };
    await change(RULE_RUNS_AN_HOUR);
    assert.deepEqual(await both(), { matches: 100, warns: null, state: "on" });
    await change(1);
    assert.deepEqual(await both(), {
      matches: 101,
      warns: 101,
      state: "paused_by_hum",
    });
  });
});
