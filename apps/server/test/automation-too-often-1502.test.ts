import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AutomationRuleInput,
  MOST_RUNS_AN_HOUR,
  parseRulePreview,
} from "@hum/session";
import { automationSteps } from "./automation-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * The page warns that Hum would have paused a rule from the matches it is sent
 * (#1504, Automation rules 8 and 9), so it is sent them all.
 */

describe("the preview and the engine", () => {
  let h: SyncHarness;
  before(async () => {
    h = await startSyncHarness();
  });
  after(() => h?.close());

  test("the engine pauses a rule at the match after 100, and the preview sends the page every one", async () => {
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
      const sent = parseRulePreview(JSON.parse(JSON.stringify(preview)));
      const [now] = await steps.rules(planner, site);
      return {
        matches: sent.matches.length,
        state: now?.state.kind,
      };
    };
    await change(MOST_RUNS_AN_HOUR);
    assert.deepEqual(await both(), { matches: 100, state: "on" });
    await change(1);
    assert.deepEqual(await both(), {
      matches: 101,
      state: "paused_by_hum",
    });
  });
});
