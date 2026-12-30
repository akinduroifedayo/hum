import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "@hum/db";
import type { AutomationRuleInput, RuleCondition } from "@hum/session";
import { runAutomationRules } from "../src/automation-engine.ts";
import { previewRule } from "../src/automation-match.ts";
import { emitEvent } from "../src/events.ts";
import { parseMeterReading, recordMeterReading } from "../src/meters.ts";
import { automationPlant } from "./automation-plant.ts";
import { startSyncHarness } from "./sync-harness.ts";

/**
 * The reading's value (#1502) and the facts of approvals and readings (#1494)
 * come from two migrations, which an install may apply in either order.
 */
const VALUES = "0204_reading_confirmed.sql";
const FACTS = "0229_automation_rule_events.sql";

for (const [late, kept] of [
  // It keeps the reading's asset, and its value is unknown.
  [VALUES, { counted: 1, facts: true }],
  // Its preview starts at the migration, so it counts nothing from before.
  [FACTS, { counted: 0, facts: false }],
] as const)
  test(`a reading from before a late ${late} raises nothing, and the next one does`, async (t) => {
    const older = fs.mkdtempSync(path.join(os.tmpdir(), "hum-late-reading-"));
    for (const file of fs.readdirSync(migrationsDir))
      if (file !== late)
        fs.copyFileSync(path.join(migrationsDir, file), path.join(older, file));
    const h = await startSyncHarness({ migrationDirectory: older });
    t.after(() => h.close());
    const at = await automationPlant(h);
    const meter = await at.make("meter", {
      site_id: at.site,
      asset_id: at.pump,
      name: "Bearing temperature",
      kind: "counter",
      unit: "°C",
    });
    const limit: RuleCondition = {
      kind: "reading",
      value: { meter_id: meter, is: "over", limit: 90, unit: "°C" },
    };
    const overLimit: AutomationRuleInput = {
      name: "Hot bearing",
      event: "meter_reading_confirmed",
      conditions: [limit],
      actions: [
        {
          kind: "raise_work_order",
          title: "Check the hot bearing",
          work_type: "corrective",
          urgency: "high",
        },
      ],
    };
    const read = async (value: number) => {
      const input = parseMeterReading(
        randomUUID(),
        {
          meter_id: meter,
          value,
          source: "typed",
          recorded_at: new Date().toISOString(),
        },
        null,
      );
      assert.ok(input);
      const saved = await at.as(at.planner, (tx) =>
        recordMeterReading(tx, at.site, input),
      );
      assert.ok(!("error" in saved), JSON.stringify(saved));
      return input.id;
    };
    const factsOf = async (reading: string) =>
      (
        await h.pool.query(
          "SELECT facts FROM hum_event WHERE record_id = $1 AND kind = 'meter_reading_confirmed'",
          [reading],
        )
      ).rows.map((row) => row.facts);
    const run = async () => {
      while ((await runAutomationRules(h.appPool)) > 0);
      const { rows } = await h.pool.query(
        "SELECT did -> 0 ->> 'reading_id' AS reading, did -> 0 ->> 'did' AS did FROM automation_rule_run ORDER BY created_at",
      );
      return rows;
    };

    const old = await read(95);
    const [was] = await factsOf(old);
    assert.equal(was?.asset?.id, kept.facts ? at.pump : undefined);
    assert.equal(was?.record?.value, undefined);

    assert.deepEqual(await migrate(h.pool), [late]);
    assert.deepEqual(await factsOf(old), [was]);
    await at.addOn(at.planner, at.site, overLimit);
    const next = await read(96);
    const [now] = await factsOf(next);
    assert.deepEqual(
      [now.record.value, now.record.meter_id, now.asset.id],
      [96, meter, at.pump],
    );
    assert.ok(now.places.includes(at.line));

    // An approval's facts are its work order's, whichever came last.
    const order = await at.raise();
    await at.as(at.planner, (tx) =>
      emitEvent(tx, {
        kind: "approval_waiting",
        siteId: at.site,
        recordId: order,
      }),
    );
    const { rows } = await h.pool.query(
      "SELECT facts FROM hum_event WHERE record_id = $1 AND kind = 'approval_waiting'",
      [order],
    );
    assert.equal(rows[0].facts.record.title, "Seal leaks");
    assert.equal(rows[0].facts.asset.id, at.pump);

    const preview = await previewRule(
      h.appPool,
      at.planner,
      at.site,
      overLimit,
      new Date(),
    );
    assert.ok(!("error" in preview));
    assert.deepEqual(
      [preview.matches.map((m) => m.reading?.value), preview.unknown],
      [[96], kept.counted],
    );
    assert.deepEqual(await run(), [{ reading: next, did: "raised" }]);
  });
