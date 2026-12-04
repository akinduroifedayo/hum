import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { AssetCommand, AuditFilter } from "@hum/session";
import { assetsOf, commandAsset } from "../../mobile/src/assets/store.ts";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { createApp } from "../src/app.ts";
import { createAuditService } from "../src/audit.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

test("an open asset receives each lifecycle change and its Activity counts after sync", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const manager = await h.person("Dana Reyes");
  const second = await h.person("Sam Okafor");
  const site = await h.createSite(
    "Drive Plant",
    [manager, second],
    ["Manager"],
  );
  const { line3, line4, pump } = await withActor(
    h.pool,
    h.admin,
    async (tx) => {
      const line3 = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Line 3",
      });
      const line4 = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Line 4",
      });
      const pump = await createRecord(tx, "asset", {
        site_id: site.id,
        name: "Vacuum Pump VP-3",
        location_id: line3.id,
      });
      return { line3, line4, pump };
    },
  );
  const phone = await h.device(manager, "manager-phone");
  const other = await h.device(second, "second-phone");
  await phone.engine.syncUntilDrained();
  await other.engine.syncUntilDrained();

  const base = "https://hum.test";
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool),
      audit: createAuditService({ pool: h.appPool }),
    },
  });
  // What the phone's audit client asks for one page, with its session.
  const page = async (filter: AuditFilter) => {
    const response = await app.request(
      `${base}/api/sites/${site.id}/audit?${new URLSearchParams({ ...filter })}`,
      { headers: h.bearer(phone.token) },
    );
    assert.equal(response.status, 200);
    return parseAuditPage(await response.json());
  };
  const open = () => {
    const shown = assetsOf(phone.store, site.id).find((a) => a.id === pump.id);
    assert.ok(shown, "the pump on the phone");
    return shown;
  };
  // The page the open Activity asks for with "State and moves" chosen.
  const activity = async () => {
    const chosen = await page({
      table: "asset",
      record: pump.id,
      activity: "State and moves",
    });
    const all = await page({ table: "asset", record: pump.id });
    return {
      entries: chosen.entries.map((entry) => entry.action),
      kindCount: chosen.activityCounts["State and moves"],
      total: all.total,
    };
  };

  let version = open().version;
  assert.equal(version, 1, "confirmed version on the first open");
  assert.deepEqual(await activity(), {
    entries: [],
    kindCount: 0,
    total: 1,
  });

  const commands: AssetCommand[] = [
    { kind: "state", from: "in_service", to: "out_of_service", reason: null },
    {
      kind: "move",
      from: { location_id: line3.id, parent_id: null },
      to: { location_id: line4.id, parent_id: null },
    },
    {
      kind: "retire",
      reason: "Replaced by VP-4",
      children: "move_up",
      child_ids: [],
    },
    { kind: "restore", reason: "Back as a spare" },
  ];
  const expectedEntries: string[] = [];
  const actions = ["State changed", "Moved", "Retired", "Restored"];
  for (const [i, command] of commands.entries()) {
    assert.deepEqual(commandAsset(phone.store, site.id, pump.id, command), {
      ok: true,
    });
    assert.equal(
      open().version,
      version,
      `${command.kind} queued: no confirmed version yet`,
    );
    await phone.engine.syncUntilDrained();
    assert.ok(open().version > version, `${command.kind} synced`);
    version = open().version;
    expectedEntries.unshift(actions[i]);
    assert.deepEqual(
      await activity(),
      { entries: expectedEntries, kindCount: i + 1, total: i + 2 },
      `${command.kind} synced`,
    );
  }

  // Another client changes the open asset; the phone only pulls.
  await other.engine.syncUntilDrained();
  const fromOther = assetsOf(other.store, site.id).find(
    (a) => a.id === pump.id,
  );
  assert.equal(fromOther?.state, "in_storage");
  assert.deepEqual(
    commandAsset(other.store, site.id, pump.id, {
      kind: "state",
      from: "in_storage",
      to: "in_service",
      reason: null,
    }),
    { ok: true },
  );
  await other.engine.syncUntilDrained();
  assert.equal(open().version, version, "not pulled yet");
  await phone.engine.syncUntilDrained();
  assert.ok(open().version > version, "pulled");
  assert.equal(open().state, "in_service");
  assert.deepEqual(await activity(), {
    entries: ["State changed", ...expectedEntries],
    kindCount: 5,
    total: 6,
  });
});
