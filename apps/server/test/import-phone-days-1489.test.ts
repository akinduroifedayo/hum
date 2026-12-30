import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { assetWork, moveFrom, stepperOf } from "@hum/session";
import { assetsOf } from "../../mobile/src/assets/store.ts";
import { lockedWhen } from "../../mobile/src/work-orders/imported-days.ts";
import {
  eventsOf,
  moveWorkOrder,
  workOrdersOf,
} from "../../mobile/src/work-orders/store.ts";
import {
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../src/import-work-order-store.ts";
import {
  type Device,
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// The days of imported work on a phone (#1489): written by the import's own
// writer, pulled over the real sync API into a phone's store, and read by the
// phone's own code.

const ZONE = "America/Chicago";
const FILE = "old-orders.csv";
type Order = ValidWorkOrder["order"];

describe("imported work reaches a phone with its own days (#1489)", () => {
  let h: SyncHarness;
  let site: Site;
  let manager: string;
  let guest: string;
  let motor: string;
  let dock: string;
  const ids: Record<string, string> = {};

  const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(h.appPool, actor, fn);
  const move = (id: string, status: string, reason = "") =>
    as(manager, async (tx) => {
      await setAuditContext(tx, { role: { role: "Manager", company: false } });
      await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
        reason,
      ]);
      await updateRecord(tx, "work_order", id, { status });
    });

  before(async () => {
    h = await startSyncHarness();
    manager = await h.person("Mona Manager");
    guest = await h.person("Dana Reyes");
    site = await h.createSite(
      "Dallas Plant 02",
      [manager, guest],
      ["Manager", "Planner"],
      ZONE,
    );
    await noCloseOutRequired(h.pool, site.id);
    await withActor(h.pool, h.admin, async (tx) => {
      dock = (
        await createRecord(tx, "location", { site_id: site.id, name: "Dock 1" })
      ).id;
      motor = (
        await createRecord(tx, "asset", {
          site_id: site.id,
          name: "Drive Motor M-304",
          location_id: dock,
        })
      ).id;
    });
    const row = (title: string, days: Partial<Order>): ValidWorkOrder => ({
      result: "valid",
      source_id: title,
      rows: [2],
      origins: [{ source: FILE, row: 2 }],
      people: [
        {
          origin: { source: FILE, row: 2 },
          field: "assigned_to",
          name: "Dana Reyes",
          person_id: guest,
        },
      ],
      order: {
        imported: true,
        site_id: site.id,
        asset_id: motor,
        location_id: dock,
        title,
        description: null,
        estimated_hours: null,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        status: "closed",
        assignee_ids: [],
        history: [
          {
            problem: "Private words",
            origins: [{ source: FILE, row: 2 }],
          },
        ],
        ...days,
      },
    });
    const rows = [
      row("H1", { completed_on: "2024-05-02", closed_on: "2024-05-03" }),
      row("H2", { completed_on: "2024-05-04" }),
      row("H3", {}),
      row("Open", { status: "approved", created_on: "2024-11-04" }),
      row("Again", { closed_on: "2024-05-06" }),
    ];
    const made = await as(h.admin, async (tx) => {
      const id = randomUUID();
      const role = { role: "Admin", company: true };
      await setAuditContext(tx, {
        role,
        source: {
          kind: "import",
          id,
          name: FILE,
          by: { personId: tx.actor, role },
        },
      });
      await createRecord(tx, "import_batch", {
        id,
        site_id: site.id,
        number: 1,
        kind: "asset",
        file_name: FILE,
        headers: "[]",
        columns: "[]",
        digest: "0".repeat(64),
      });
      return writeImportedWorkOrders(tx, { id, site_id: site.id }, rows);
    });
    for (const [i, { order }] of rows.entries())
      ids[order.title] = made[i] ?? "";
    ids.Native = (
      await as(manager, async (tx) => {
        await setAuditContext(tx, {
          role: { role: "Manager", company: false },
        });
        return createRecord(tx, "work_order", {
          site_id: site.id,
          asset_id: motor,
          location_id: dock,
          title: "Native",
          work_type: "corrective",
          urgency: "normal",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(Date.now() + 86_400_000),
        });
      })
    ).id;
  });
  after(() => h.close());

  const phoneOf = async (person: string) => {
    const phone = await h.device(person, `days-${randomUUID()}`);
    await phone.engine.syncUntilDrained();
    return phone;
  };
  const shown = (phone: Device, title: string) => {
    const all = workOrdersOf(
      phone.store,
      site.id,
      { id: manager, name: "Mona Manager", role: "Manager" },
      assetsOf(phone.store, site.id),
    );
    const order = all.orders.find((o) => o.id === ids[title]);
    assert.ok(order, `${title} is on the phone`);
    const events = eventsOf(phone.store, order.id, all.pending);
    return {
      order,
      orders: all.orders,
      when: lockedWhen(order, ZONE),
      steps: stepperOf(order.status, events, order.imported).map(
        (s) => s.at ?? s.old_day,
      ),
    };
  };
  const payload = (phone: Device, title: string) =>
    phone.store.records("work_order").find((r) => r.id === ids[title])?.data;

  it("shows only the days the file gave, never the day Hum got it", async () => {
    const phone = await phoneOf(manager);
    assert.equal(shown(phone, "H1").when, "Fri 3 May 2024");
    assert.deepEqual(shown(phone, "H1").steps.slice(4), [
      "2024-05-02",
      "2024-05-03",
    ]);
    assert.equal(shown(phone, "H2").when, "Completed Sat 4 May 2024");
    assert.deepEqual(shown(phone, "H2").steps.slice(4), ["2024-05-04", null]);
    assert.equal(shown(phone, "H3").when, "No closing date");
    assert.deepEqual(shown(phone, "H3").steps, Array(6).fill(null));
    const { history } = assetWork(shown(phone, "H1").orders, new Set([motor]));
    assert.deepEqual(
      history.map((o) => [o.title, lockedWhen(o, ZONE)]),
      [
        ["Again", "Mon 6 May 2024"],
        ["H2", "Completed Sat 4 May 2024"],
        ["H1", "Fri 3 May 2024"],
        ["H3", "No closing date"],
      ],
    );
  });

  it("sends the days alone, and nothing new on work made in Hum", async () => {
    const phone = await phoneOf(manager);
    assert.deepEqual(payload(phone, "H1")?.imported, {
      created_on: null,
      due: null,
      started_on: null,
      completed_on: "2024-05-02",
      closed_on: "2024-05-03",
      closed_there: true,
    });
    assert.ok(!("imported" in (payload(phone, "Native") ?? {})));
    const held = JSON.stringify(phone.store.records("work_order"));
    assert.doesNotMatch(held, /Private words|old-orders|person_id/);
  });

  it("goes by Hum's own moment once reopened or cancelled, first on the phone and then from Hum", async () => {
    const phone = await phoneOf(manager);
    const again = ids.Again ?? "";
    moveWorkOrder(phone.store, again, moveFrom("closed", "reopen", "Noisy"));
    const queued = shown(phone, "Again");
    assert.equal(queued.order.status, "in_progress");
    assert.doesNotMatch(queued.when, /2024/);
    assert.equal(queued.order.imported?.closed_there, false);
    await phone.engine.syncUntilDrained();
    await move(again, "complete");
    await move(again, "closed");
    await move(ids.Open ?? "", "cancelled", "Made twice");
    await phone.engine.syncUntilDrained();
    const closed = shown(phone, "Again");
    assert.equal(closed.order.status, "closed");
    assert.match(closed.when, /^\d+ \w{3} 20\d\d, \d\d:\d\d$/);
    assert.match(closed.steps[5] ?? "", /T/);
    const open = shown(phone, "Open").order;
    assert.equal(open.status, "cancelled");
    assert.match(lockedWhen(open, ZONE), /^\d+ \w{3} 20\d\d, \d\d:\d\d$/);
  });
});
