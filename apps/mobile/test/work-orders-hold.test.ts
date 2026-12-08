import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { liveTimeCategories } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { phoneHoldReasonIcon } from "../src/work-orders/hold-model.ts";
import {
  holdReasonsOf,
  labourSettingOf,
  logTime,
  putOnHold,
  resumeWork,
  timeSheetOf,
  undoHold,
  workOrdersOf,
} from "../src/work-orders/store.ts";

// On hold and each person's time on the phone, with no signal (#158).
// Sample: WO-1039 Replace inlet filter on AC-02, Dana Reyes leading.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const ORDER = "5a1e0000-0000-4000-8000-000000001039";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const MARCO = "aa0c0000-0000-4000-8000-000000000002";
const ME = { id: DANA, name: "Dana Reyes", role: "Technician" as const };

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version: 1, field_versions: {}, deleted_at: null, ...data },
});

// Yesterday, so a hold queued now comes after every fixture time.
const DAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;
let ids = 0;
const nextId = () =>
  `b01d0000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

function phone(extra: SyncedRow[] = []): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-hold-"));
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
          row("work_order", {
            id: ORDER,
            site_id: SITE,
            code: "WO-1039",
            asset_id: null,
            location_id: LINE,
            title: "Replace inlet filter on AC-02",
            work_type: "corrective",
            sub_type_id: null,
            description: null,
            estimated_hours: 1,
            status: "in_progress",
            status_since: at("08:00"),
            urgency: "normal",
            priority: 3,
            priority_overridden: false,
            target_from: at("07:00"),
            finish_by: "2026-12-16T07:00:00.000Z",
            created_by: MARCO,
            created_at: at("07:00"),
            lead_id: DANA,
            assignee_ids: [MARCO],
            crew_id: null,
            scheduled_day: DAY,
            scheduled_shift_id: null,
            scheduled_start_time: null,
          }),
          row("work_order_time", {
            id: "71ae0000-0000-4000-8000-000000000001",
            site_id: SITE,
            work_order_id: ORDER,
            person_id: MARCO,
            kind: "start",
            started_at: at("08:30"),
            ended_at: null,
            hold_id: null,
            created_by: MARCO,
            created_at: at("08:30"),
          }),
          ...extra,
        ],
      },
    ],
  });
  return store;
}

const view = (store: DeviceStore) => workOrdersOf(store, SITE, ME, []);
const order = (store: DeviceStore) => {
  const found = view(store).orders.find((o) => o.id === ORDER);
  assert.ok(found);
  return found;
};

describe("on hold on the phone, with no signal (#158)", () => {
  it("offers the site's pulled hold reasons, or WO rule 9's five", () => {
    assert.equal(holdReasonsOf(phone(), SITE).reasons.length, 5);
    const store = phone([
      row("site_hold_reasons", {
        id: "4e450000-0000-4000-8000-000000000001",
        site_id: SITE,
        reasons: [
          { key: "parts", name: "Parts", retired_at: null, retired_by: null },
          {
            key: "vendor",
            name: "Vendor",
            retired_at: at("06:00"),
            retired_by: MARCO,
          },
        ],
      }),
    ]);
    assert.deepEqual(
      holdReasonsOf(store, SITE).reasons.map((r) => r.name),
      ["Parts", "Vendor"],
    );
    assert.deepEqual(putOnHold(store, order(store), "vendor", null, nextId), {
      ok: false,
      problem: "reason_not_offered",
    });
  });

  it("shows the icon an Admin picked for a pulled reason, else its key's or hold (#356)", () => {
    const store = phone([
      row("site_hold_reasons", {
        id: "4e450000-0000-4000-8000-000000000002",
        site_id: SITE,
        reasons: [
          { key: "parts", name: "Parts", retired_at: null, retired_by: null },
          {
            key: "r-crane",
            name: "Waiting for crane",
            retired_at: null,
            retired_by: null,
            icon_key: "machine-access",
          },
          {
            key: "r-scaffold",
            name: "Scaffold",
            retired_at: at("06:00"),
            retired_by: MARCO,
            icon_key: "approval",
          },
          // An icon from a newer Hum this phone doesn't know.
          {
            key: "r-new",
            name: "Newer",
            retired_at: null,
            retired_by: null,
            icon_key: "rocket",
          },
        ],
      }),
    ]);
    const reasons = holdReasonsOf(store, SITE).reasons;
    assert.deepEqual(
      reasons.map((r) => r.icon_key),
      [null, "machine-access", "approval", null],
    );
    assert.equal(phoneHoldReasonIcon(reasons, "r-crane"), "machine-access");
    assert.equal(phoneHoldReasonIcon(reasons, "r-scaffold"), "approval");
    assert.equal(phoneHoldReasonIcon(reasons, "parts"), "part");
    assert.equal(phoneHoldReasonIcon(reasons, "r-new"), "hold");
    assert.equal(phoneHoldReasonIcon(reasons, "information"), "information");
  });

  it("queues a hold: the work order shows On hold, and every running timer stops where it began", () => {
    const store = phone();
    logTime(store, order(store), DANA, { kind: "start", at: at("08:45") });
    const held = putOnHold(
      store,
      order(store),
      "parts",
      "  Back order ",
      nextId,
    );
    assert.ok(held.ok);
    const shown = view(store);
    assert.equal(order(store).status, "on_hold");
    const hold = shown.holds.find((h) => h.work_order_id === ORDER);
    assert.equal(hold?.reason, "Waiting for parts");
    assert.equal(hold?.note, "Back order");
    assert.equal(hold?.pending, true);
    const sheet = timeSheetOf(
      store,
      ORDER,
      shown.holds,
      new Date(Date.now() + 60_000).toISOString(),
    );
    for (const p of sheet.people) {
      assert.equal(p.running, null, p.person_id);
      assert.equal(p.stopped?.hold_id, hold?.id);
    }
    assert.equal(sheet.hold_count, 1);
  });

  it("Undo before upload takes the hold back: nothing reaches Hum and the timers run on with no gap", () => {
    const store = phone();
    const held = putOnHold(store, order(store), "parts", null, nextId);
    assert.ok(held.ok);
    const before = store.outbox().length;
    assert.equal(
      undoHold(store, {
        change_id: held.change_id,
        work_order_id: ORDER,
        hold_id: held.hold_id,
      }),
      "withdrawn",
    );
    assert.equal(store.outbox().length, before - 1);
    assert.equal(order(store).status, "in_progress");
    const sheet = timeSheetOf(store, ORDER, view(store).holds, at("10:00"));
    const marco = sheet.people.find((p) => p.person_id === MARCO);
    assert.equal(marco?.running, at("08:30"));
    assert.equal(marco?.intervals.length, 1);
  });

  it("refuses Undo once something was queued on it after the hold; Resume is the way back", () => {
    const store = phone();
    const held = putOnHold(store, order(store), "parts", null, nextId);
    assert.ok(held.ok);
    resumeWork(store, ORDER, held.hold_id);
    assert.equal(
      undoHold(store, {
        change_id: held.change_id,
        work_order_id: ORDER,
        hold_id: held.hold_id,
      }),
      "refused",
    );
    assert.equal(order(store).status, "in_progress");
    assert.equal(view(store).holds[0]?.end_kind, "resumed");
  });

  it("sends Undo to Hum once the hold is on its way", () => {
    const store = phone();
    const held = putOnHold(store, order(store), "parts", null, nextId);
    assert.ok(held.ok);
    store.markUploading([held.change_id]);
    assert.equal(
      undoHold(store, {
        change_id: held.change_id,
        work_order_id: ORDER,
        hold_id: held.hold_id,
      }),
      "queued",
    );
    const last = store.outbox().at(-1)?.change;
    assert.deepEqual(last?.fields, {
      kind: "undo_hold",
      hold_id: held.hold_id,
    });
  });

  it("queues each person's own time; time added by hand is kept as entered", () => {
    const store = phone();
    assert.deepEqual(
      logTime(store, order(store), DANA, {
        kind: "manual",
        started_at: at("10:00"),
        ended_at: at("09:00"),
      }),
      { ok: false, problem: "time_invalid" },
    );
    const added = logTime(store, order(store), DANA, {
      kind: "manual",
      started_at: at("06:00"),
      ended_at: at("07:30"),
    });
    assert.ok(added.ok);
    const sheet = timeSheetOf(store, ORDER, [], at("09:00"));
    const dana = sheet.people.find((p) => p.person_id === DANA);
    assert.equal(dana?.total_ms, 90 * 60_000);
    const change = store.outbox().at(-1)?.change;
    assert.equal(change?.table, "work_order_time");
    assert.equal(change?.fields.person_id, DANA);
  });

  it("queues category choices from the phone's last pull on manual time and explicit stops", () => {
    const store = phone([
      row("site_labour_setting", {
        id: SITE,
        site_id: SITE,
        categories: [
          {
            key: "normal",
            name: "Normal",
            multiplier: "1",
            retired_at: null,
            retired_by: null,
          },
          {
            key: "standby",
            name: "Standby",
            multiplier: "1.25",
            retired_at: null,
            retired_by: null,
          },
          {
            key: "travel",
            name: "Travel",
            multiplier: "1",
            retired_at: at("06:00"),
            retired_by: MARCO,
          },
        ],
      }),
    ]);
    const choices = liveTimeCategories(labourSettingOf(store, SITE).categories);
    assert.deepEqual(
      choices.map(({ name, multiplier }) => [name, multiplier]),
      [
        ["Normal", "1"],
        ["Standby", "1.25"],
      ],
    );
    const standby = choices.find(({ name }) => name === "Standby");
    assert.ok(standby);
    assert.ok(
      logTime(store, order(store), MARCO, {
        kind: "manual",
        started_at: at("07:00"),
        ended_at: at("08:00"),
        category: standby.key,
      }).ok,
    );
    assert.ok(
      logTime(store, order(store), MARCO, {
        kind: "stop",
        at: at("09:00"),
        reason: "stopped_by_me",
        category: standby.key,
      }).ok,
    );
    assert.deepEqual(
      store
        .outbox()
        .map(({ change }) => [change.fields.kind, change.fields.category]),
      [
        ["manual", "standby"],
        ["stop", "standby"],
      ],
    );
  });

  it("queues a stop with why it stopped: by the person unless they switched work orders (#161)", () => {
    const store = phone();
    logTime(store, order(store), MARCO, { kind: "stop", at: at("09:00") });
    assert.equal(
      store.outbox().at(-1)?.change.fields.stop_reason,
      "stopped_by_me",
    );
    logTime(store, order(store), MARCO, {
      kind: "start",
      at: at("09:10"),
    });
    logTime(store, order(store), MARCO, {
      kind: "stop",
      at: at("09:20"),
      reason: "switched",
    });
    assert.equal(store.outbox().at(-1)?.change.fields.stop_reason, "switched");
    const marco = timeSheetOf(store, ORDER, [], at("10:00")).people.find(
      (p) => p.person_id === MARCO,
    );
    assert.deepEqual(
      marco?.intervals.map((i) => i.stop_reason),
      ["stopped_by_me", "switched"],
    );
  });
});
