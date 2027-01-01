import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { Action, Role } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  changeAssetDowntime,
  downtimeByAsset,
  type PhoneStop,
  saveAssetDowntime,
  stopsByAsset,
} from "../src/assets/downtime.ts";
import { stopRights } from "../src/assets/stops.ts";
import { notAppliedReason, stopEntered } from "../src/inbox/copy.ts";
import { does, shows } from "./phone-assets-scene.ts";
import { NOW, placeRecord, TZ } from "./phone-record-scene.ts";

// Stops with or without a work order on the phone (#1734). Invented data.

mock.timers.enable({ apis: ["Date", "setInterval"], now: NOW });

const SITE = "11111111-1111-4111-8111-111111111111";
const PUMP = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";
const say = t as (key: string, given?: Record<string, string>) => string;
const words = (key: string) =>
  say(`mobile.assets.DowntimePanel.AssetDowntimePanel.${key}`);
const minutes = (n: number) => new Date(NOW + n * 60_000).toISOString();

const dirs: string[] = [];
after(() => {
  mock.timers.reset();
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (id: string, over: object = {}) => ({
  table: "asset_downtime",
  row: {
    id,
    site_id: SITE,
    asset_id: PUMP,
    work_order_id: null,
    stopped_at: minutes(-60),
    restarted_at: minutes(-40),
    planned: "planned",
    start_uncertain: false,
    recorded_by_name: "Ana Duarte",
    created_at: minutes(-30),
    version: 1,
    field_versions: {},
    deleted_at: null,
    ...over,
  },
});

function openStore(rows: object[] = []): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-stops-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [{ site_id: SITE, cursor: "c", more: false, rows: rows as never }],
  });
  return store;
}
const stopsOf = (store: DeviceStore) =>
  stopsByAsset(store, SITE).get(PUMP) ?? [];
const record = (store: DeviceStore, over: object = {}) =>
  saveAssetDowntime(store, SITE, {
    asset_id: PUMP,
    work_order_id: null,
    stopped_at: minutes(0),
    restarted_at: null,
    planned: "unknown",
    start_uncertain: false,
    ...over,
  });

describe("stops this phone holds", () => {
  it("shows a stop and its restart before Hum has either", () => {
    const store = openStore([row("aaaaaaaa-0000-4000-8000-000000000001")]);
    record(store, { start_uncertain: true });
    const [now, before] = stopsOf(store);
    assert.ok(now && before);
    assert.equal(now.restarted_at, null);
    assert.equal(now.start_uncertain, true);
    assert.equal(now.work_order_id, null);
    assert.equal(now.reached_at, null);
    assert.notEqual(now.sync, "synced");
    assert.equal(before.recorded_by, "Ana Duarte");
    assert.equal(before.planned, "planned");
    changeAssetDowntime(store, now.id, {
      kind: "downtime_restart",
      restarted_at: minutes(20),
    });
    assert.equal(stopsOf(store)[0]?.restarted_at, minutes(20));
    assert.equal(downtimeByAsset(store, SITE).get(PUMP)?.id, now.id);
    store.close();
  });

  it("ends a stop Hum already held under this person's own report of it", () => {
    const held = "aaaaaaaa-0000-4000-8000-000000000001";
    const running = row(held, {
      work_order_id: "44444444-4444-4444-8444-444444444444",
      restarted_at: null,
    });
    const store = openStore([running]);
    record(store, { work_order_id: ORDER });
    const own = store.outbox()[0]?.change;
    assert.ok(own);
    store.applyReceipts([
      {
        change_id: own.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions: {},
        conflicts: [],
        downtime_id: held,
      },
    ]);
    store.applyPull({
      sites: [SITE],
      pages: [
        { site_id: SITE, cursor: "d", more: false, rows: [running] as never },
      ],
    });
    const [stop, ...more] = stopsOf(store);
    assert.ok(stop);
    assert.deepEqual(more, []);
    assert.equal(stop.id, held);
    const ana = reader(["linkAssetDowntime"], ["Technician"], "ana");
    assert.equal(stopRights(ana, pump).on(stop).restart, true);
    const cy = reader(["linkAssetDowntime"], ["Technician"], "cy");
    assert.equal(stopRights(cy, pump).on(stop).restart, false);
    changeAssetDowntime(store, held, {
      kind: "downtime_restart",
      restarted_at: minutes(5),
    });
    assert.equal(store.outbox().at(-1)?.change.record_id, own.record_id);
    assert.equal(stopsOf(store)[0]?.restarted_at, minutes(5));
    store.close();
  });

  it("shows a link and a correction waiting to send", () => {
    const id = "aaaaaaaa-0000-4000-8000-000000000001";
    const store = openStore([row(id)]);
    changeAssetDowntime(store, id, {
      kind: "downtime_link",
      work_order_id: ORDER,
    });
    assert.equal(stopsOf(store)[0]?.work_order_id, ORDER);
    changeAssetDowntime(store, id, {
      kind: "downtime_correct",
      reason: "Read the clock wrong",
      from_version: 1,
      stopped_at: minutes(-70),
      restarted_at: minutes(-40),
      planned: "unplanned",
      start_uncertain: true,
    });
    const [stop] = stopsOf(store);
    assert.equal(stop?.stopped_at, minutes(-70));
    assert.equal(stop?.planned, "unplanned");
    assert.ok(stop && !("reason" in stop));
    changeAssetDowntime(store, id, {
      kind: "downtime_unlink",
      reason: "Another machine",
      from_version: 1,
    });
    assert.equal(stopsOf(store)[0]?.work_order_id, null);
    store.close();
  });
});

const order = {
  id: ORDER,
  asset_id: PUMP,
  status: "in_progress",
  code: "WO-0042",
  title: "Align case sealer drive",
  lead_id: "ana",
  assignee_ids: [],
  crew_id: null,
};
const stop: PhoneStop = {
  id: "s1",
  site_id: SITE,
  asset_id: PUMP,
  work_order_id: null,
  stopped_at: minutes(-20),
  restarted_at: null,
  planned: "unknown",
  start_uncertain: false,
  version: 1,
  recorded_by: "Ana Duarte",
  reached_at: minutes(-19),
  sync: "synced",
};
const reader = (
  actions: Action[],
  roles: Role[] = ["Viewer"],
  personId = "bo",
) => ({
  may: (action: Action) => actions.includes(action),
  roles,
  personId,
  schedule: { crews: [] },
  orders: [order] as never[],
});
const pump = { id: PUMP, name: "Case Packer CP-04", state: "in_service" };

describe("what a person may do about a stop", () => {
  const offers = (
    who: ReturnType<typeof reader>,
    over: object = {},
    on = pump,
  ) => {
    const { order: open, ...does } = stopRights(who, on).on({
      ...stop,
      ...over,
    });
    return { ...does, order: open !== null };
  };
  const none = {
    order: false,
    restart: false,
    link: false,
    correct: false,
    unlink: false,
  };

  it("gives a reader nothing, and the permission only a restart", () => {
    assert.deepEqual(offers(reader([])), none);
    assert.deepEqual(offers(reader(["recordStopWithoutWorkOrder"])), {
      ...none,
      restart: true,
    });
  });

  it("lets assigned work record, restart and link, as before", () => {
    const ana = reader(["linkAssetDowntime"], ["Technician"], "ana");
    assert.equal(stopRights(ana, pump).granted, false);
    assert.equal(stopRights(ana, pump).mine.length, 1);
    assert.deepEqual(offers(ana), { ...none, restart: true, link: true });
    const other = reader(["linkAssetDowntime"], ["Technician"], "cy");
    assert.deepEqual(offers(other), none);
  });

  it("leaves correcting and unlinking to a Supervisor, once Hum holds the stop", () => {
    const sam = reader(
      ["correctAssetDowntime", "linkAssetDowntime"],
      ["Supervisor"],
    );
    assert.deepEqual(offers(sam, { work_order_id: ORDER }), {
      ...none,
      order: true,
      correct: true,
      unlink: true,
    });
    assert.deepEqual(offers(sam, { version: 0 }), none);
    assert.deepEqual(offers(sam, {}, { ...pump, state: "retired" }), none);
  });
});

const scene = (file: string, name: string, data: object, props: object) =>
  placeRecord(
    file,
    name,
    { more: ["assets/Stops.tsx", "assets/DowntimePanel.tsx"] },
    {
      stopRights,
      codeOf: (o: { code: string }) => o.code,
      stateTag: (state: string) => ({ label: state, tone: "amber" }),
    },
  )({
    data: {
      timeZone: TZ,
      assets: [pump],
      personName: "Ana Duarte",
      downtime: {},
      ...data,
    },
    ...props,
  });
describe("Record downtime under Report a problem", () => {
  const lead = (data: object) =>
    scene("assets/Stops.tsx", "StopLead", data, { assetId: PUMP });

  it("is there only for who may use it, and turns into the restart", () => {
    assert.throws(
      () => lead({ ...reader([]), stopsOf: () => [stop] }),
      /draws nothing/,
    );
    const granted = reader(["recordStopWithoutWorkOrder"]);
    assert.deepEqual(does(lead({ ...granted, stopsOf: () => [] })), [
      words("label.3"),
    ]);
    const running = lead({ ...granted, stopsOf: () => [stop] });
    assert.deepEqual(does(running), [words("label.2")]);
    assert.ok(shows(running).includes("20 min so far"));
  });
});

describe("a machine's stops on its page", () => {
  const section = (data: object, props: object = {}) =>
    scene("assets/Stops.tsx", "StopsSection", data, {
      asset: pump,
      onOpenOrder: () => {},
      ...props,
    });
  const over = { ...stop, restarted_at: minutes(0) };

  it("says nothing of a work order this phone doesn't hold", () => {
    const drawn = section({
      ...reader([]),
      orders: [],
      stopsOf: () => [{ ...over, work_order_id: ORDER }],
    });
    assert.doesNotMatch(shows(drawn).join("\n"), /work order/i);
    assert.ok(does(drawn).includes(say("mobile.stops.all")));
  });

  it("says a stop waits for signal and made no work order", () => {
    const drawn = section({
      ...reader(["recordStopWithoutWorkOrder"]),
      stopsOf: () => [{ ...stop, version: 0, sync: "saved_on_device" }],
    });
    assert.ok(shows(drawn).includes(say("mobile.stops.sendsLater")));
    assert.ok(does(drawn).includes(say("mobile.stops.earlier")));
  });

  it("is not there at all for a reader with nothing to read", () => {
    assert.throws(
      () => section({ ...reader([]), stopsOf: () => [] }),
      /draws nothing/,
    );
  });

  it("opens one stop, its start never given as exact", () => {
    const sheet = scene(
      "assets/Stops.tsx",
      "StopsSheet",
      {
        ...reader(
          ["linkAssetDowntime", "correctAssetDowntime"],
          ["Supervisor"],
        ),
        stopsOf: () => [{ ...over, start_uncertain: true }],
      },
      {
        assetId: PUMP,
        start: { kind: "stop", id: "s1" },
        onOpenOrder: () => {},
        onClose: () => {},
      },
    );
    const said = shows(sheet).join("\n");
    assert.match(said, /At least 20 min/);
    assert.match(said, /before/i);
    assert.match(said, /Ana Duarte/);
    assert.ok(does(sheet).includes(say("mobile.stops.link")));
    assert.ok(does(sheet).includes(words("label.4")));
    assert.ok(!does(sheet).includes(say("mobile.stops.unlink")));
  });
});

describe("a stop Hum refused", () => {
  const why = (reason: string, detail: string | null, fields: object = {}) =>
    notAppliedReason({
      reason,
      detail,
      change: { table: "asset_downtime", fields },
    } as never);

  it("says why in the person's words", () => {
    assert.equal(
      why("not_allowed", null),
      say("mobile.stops.refused.not_assigned"),
    );
    assert.equal(
      why("invalid", "downtime_asset_retired"),
      say("mobile.stops.refused.asset_retired"),
    );
    // A link refused reads the same whether the work order is elsewhere or hidden.
    const link = { kind: "downtime_link", work_order_id: ORDER };
    assert.equal(
      why("unknown_record", null, link),
      why("invalid", "not_found", link),
    );
  });

  it("says what became of an answer Hum couldn't take, and what to do next (#1736)", () => {
    const answer = { kind: "downtime_classify" };
    const said = [
      ["downtime_already_answered", /already has a different answer/],
      ["downtime_reason_invalid", /reason isn’t on this site’s list/],
      ["downtime_component_invalid", /part isn’t on this machine/],
    ] as const;
    // On an answer of its own, and on a stop recorded with one.
    for (const [detail, what] of said)
      for (const fields of [answer, {}]) {
        const words = why("invalid", detail, fields);
        assert.match(words, what);
        assert.match(words, /Supervisor/, "and who can put it right");
        assert.doesNotMatch(words, /downtime_|column|field/);
      }
  });

  it("gives back what the person entered in the form's words, never a column's", () => {
    const show = (value: unknown) => String(value);
    assert.deepEqual(
      stopEntered(
        {
          asset_id: "a-1",
          work_order_id: null,
          stopped_at: "2026-12-30T19:13:31.715Z",
          restarted_at: null,
          planned: "unplanned",
          start_uncertain: true,
        },
        "America/Chicago",
        show,
      ),
      [
        {
          label: say("mobile.assets.DowntimePanel.DowntimeForm.2"),
          value: "Before Wed 30 Dec, 13:13",
        },
        { label: say("mobile.stops.planned"), value: "Unplanned" },
      ],
    );
    // A work order this phone no longer holds isn't named, not even by its ID.
    assert.deepEqual(
      stopEntered(
        { kind: "downtime_link", work_order_id: ORDER },
        "America/Chicago",
        show,
      ),
      [],
    );
  });
});
