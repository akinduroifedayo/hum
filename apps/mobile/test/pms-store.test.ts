import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { pmSkipTarget, pmView } from "@hum/session";
import type { ServerRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  discardSkip,
  pmNodesOf,
  pmOutcomesOf,
  sitePmShare,
  skipPmCycle,
  withdrawSkip,
} from "../src/pms/store.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const OTHER = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a02";
const ASSET = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const PM = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f901";
const ORDER = "3d4e5f60-7182-4930-a4b5-c6d7e8f90112";
const OUTCOME = "4e5f6071-8293-4a41-b5c6-d7e8f9011223";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const pmRow = (extra: Partial<ServerRow> = {}): ServerRow => ({
  id: PM,
  site_id: SITE,
  asset_id: ASSET,
  code: "PM-0001",
  title: "Grease conveyor bearings",
  work_type: "preventive",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 30,
  start_on: "2026-11-01",
  lead_days: 5,
  estimated_hours: 1.5,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2026-12-31",
  cycle_index: 2,
  deleted_at: null,
  version: 3,
  field_versions: {},
  ...extra,
});

function storeWithPm(rows: { table: string; row: ServerRow }[] = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-pms-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          {
            table: "site",
            row: {
              id: SITE,
              name: "Riverside",
              pm_tolerance_share: 0.15,
              version: 1,
              field_versions: {},
            },
          },
          {
            table: "work_order",
            row: {
              id: ORDER,
              site_id: SITE,
              code: "WO-0042",
              version: 1,
              field_versions: {},
            },
          },
          { table: "pm", row: pmRow() },
          {
            table: "pm_cycle_outcome",
            row: {
              id: OUTCOME,
              site_id: SITE,
              pm_id: PM,
              cycle_index: 1,
              due_on: "2026-12-01",
              ended_on: "2026-11-29",
              work_order_id: ORDER,
              outcome: "early",
              reason: null,
              version: 1,
              field_versions: {},
            },
          },
          ...rows,
        ],
      },
    ],
  });
  return store;
}

function targetOf(store: DeviceStore) {
  const node = pmNodesOf(store, SITE)[0];
  assert.ok(node);
  const target = pmSkipTarget(
    pmView(node.pm, {
      assetState: "in_service",
      siteShare: 0.1,
      open: null,
      last: null,
    }),
  );
  assert.ok(target);
  return target;
}

describe("PMs on the phone (#518)", () => {
  it("reads the synced PM, its outcome with the order's number, and the site share", () => {
    const store = storeWithPm();
    const [node] = pmNodesOf(store, SITE);
    assert.equal(node?.pm.code, "PM-0001");
    assert.equal(node?.pm.version, 3);
    assert.equal(node?.sync, "synced");
    assert.equal(node?.skip, null);
    assert.deepEqual(pmNodesOf(store, OTHER), []);
    const [outcome] = pmOutcomesOf(store, SITE);
    assert.equal(outcome?.work_order_code, "WO-0042");
    assert.equal(outcome?.outcome, "early");
    assert.equal(sitePmShare(store, SITE), 0.15);
    assert.equal(sitePmShare(store, OTHER), null);
  });

  it("leaves out a removed PM", () => {
    const store = storeWithPm();
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          more: false,
          rows: [
            {
              table: "pm",
              row: pmRow({ deleted_at: "2026-12-10T00:00:00Z", version: 4 }),
            },
          ],
        },
      ],
    });
    assert.deepEqual(pmNodesOf(store, SITE), []);
  });

  it("walks an offline skip through Saved on device, Queued, Uploading and Synced, keeping Hum's dates until the pull", () => {
    const store = storeWithPm();
    const blank = skipPmCycle(store, PM, targetOf(store), "  ", false);
    assert.deepEqual(blank, { ok: false, problem: "blank" });

    const done = skipPmCycle(
      store,
      PM,
      targetOf(store),
      " Line down for the refit ",
      false,
    );
    assert.ok(done.ok);
    const saved = pmNodesOf(store, SITE)[0];
    assert.equal(saved?.sync, "saved_on_device");
    assert.deepEqual(saved?.skip, {
      change_id: done.change_id,
      cycle_index: 2,
      reason: "Line down for the refit",
      paused: false,
    });
    assert.equal(saved?.pm.next_due_on, "2026-12-31", "Hum's date stays");

    store.queueSaved();
    assert.equal(pmNodesOf(store, SITE)[0]?.sync, "queued");
    store.markUploading([done.change_id]);
    assert.equal(pmNodesOf(store, SITE)[0]?.sync, "uploading");
    store.applyReceipts([
      {
        change_id: done.change_id,
        outcome: "applied",
        record_version: 4,
        field_versions: {},
        conflicts: [],
      },
    ]);
    const applied = pmNodesOf(store, SITE)[0];
    assert.equal(applied?.sync, "uploading", "until Hum's copy arrives");
    assert.ok(applied?.skip, "the skip still shows beside the last outcome");

    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          more: false,
          rows: [
            {
              table: "pm",
              row: pmRow({
                version: 4,
                cycle_index: 3,
                next_due_on: "2027-01-30",
              }),
            },
          ],
        },
      ],
    });
    const synced = pmNodesOf(store, SITE)[0];
    assert.equal(synced?.sync, "synced");
    assert.equal(synced?.skip, null);
    assert.equal(synced?.pm.next_due_on, "2027-01-30");
  });

  it("sends a pause-caused skip with its cause", () => {
    const store = storeWithPm();
    const target = { ...targetOf(store), pausedBy: "out_of_service" as const };
    const done = skipPmCycle(store, PM, target, "Motor out for repair", true);
    assert.ok(done.ok);
    assert.equal(pmNodesOf(store, SITE)[0]?.skip?.paused, true);
    const sent = store.outbox()[0]?.change.fields;
    assert.deepEqual(sent, {
      kind: "skip",
      cycle_index: 2,
      reason: "Motor out for repair",
      because: "asset_not_in_service",
    });
  });

  it("takes back a skip before it uploads", () => {
    const store = storeWithPm();
    const done = skipPmCycle(store, PM, targetOf(store), "Shutdown", false);
    assert.ok(done.ok);
    assert.equal(withdrawSkip(store, done.change_id), true);
    assert.equal(pmNodesOf(store, SITE)[0]?.skip, null);
  });

  it("shows a refused skip for review with Hum's reason, and Discard drops it", () => {
    const store = storeWithPm();
    const done = skipPmCycle(store, PM, targetOf(store), "Shutdown", false);
    assert.ok(done.ok);
    store.queueSaved();
    store.markUploading([done.change_id]);
    store.applyReceipts([
      {
        change_id: done.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "pm_cycle_changed",
      },
    ]);
    const refused = pmNodesOf(store, SITE)[0];
    assert.equal(refused?.sync, "needs_review");
    assert.equal(refused?.skip?.reason, "Shutdown");
    assert.deepEqual(refused?.refusal, {
      change_id: done.change_id,
      reason: "invalid",
      detail: "pm_cycle_changed",
    });
    discardSkip(store, done.change_id);
    const after = pmNodesOf(store, SITE)[0];
    assert.equal(after?.refusal, null);
    assert.equal(after?.skip, null);
  });

  it("refuses a skip for a PM the phone doesn't hold", () => {
    const store = storeWithPm();
    const result = skipPmCycle(
      store,
      "5f607182-93a4-4b52-86d7-e8f901122334",
      targetOf(store),
      "Shutdown",
      false,
    );
    assert.deepEqual(result, { ok: false, problem: "pm_missing" });
  });
});
