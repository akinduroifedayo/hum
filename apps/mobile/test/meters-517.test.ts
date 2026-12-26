import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  filteredReadings,
  readingCounts,
  sampleSession,
  withRole,
} from "@hum/session";
import type { Json } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  type MeterAnswer,
  meterWriter,
  recoverDecision,
  recoverMeter,
} from "../src/meters/api.ts";
import { planForecasts } from "../src/meters/copy.ts";
import {
  metersOf,
  newestFirst,
  phoneMeterActions,
  readingDraft,
  readingRowActions,
  recordReadings,
  toCheck,
} from "../src/meters/data.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a51";
const ASSET = "7a2c2a52-0d0e-4b65-9a57-1f0d7c3b9a52";
const HOURS = "8b3c2a52-0d0e-4b65-9a57-1f0d7c3b9a53";
const CYCLES = "9c4c2a52-0d0e-4b65-9a57-1f0d7c3b9a54";
const SAM = "p-sam";
const me = { id: "p-me", name: "Robin Tech" };

const DAY = 86_400_000;
const start = Date.parse("2026-12-01T08:00:00.000Z");
const at = (days: number) => new Date(start + days * DAY).toISOString();
const now = new Date(start + 4 * DAY);

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const sync = { version: 1, field_versions: {}, deleted_at: null };
let seq = 100;

function meterRow(id: string, kind: "hours" | "counter", more = {}) {
  return {
    table: "meter",
    row: {
      ...sync,
      id,
      site_id: SITE,
      asset_id: ASSET,
      name: kind === "hours" ? "Run hours" : "Load cycles",
      kind,
      unit: kind === "hours" ? "hr" : "cycles",
      flag_multiple: 3,
      created_at: at(-10),
      ...more,
    },
  };
}

function readingRow(
  id: string,
  meter: string,
  value: number,
  day: number,
  more: Record<string, Json> = {},
) {
  return {
    table: "meter_reading",
    row: {
      ...sync,
      id,
      site_id: SITE,
      meter_id: meter,
      work_order_id: null,
      value,
      source: "typed",
      recorded_at: at(day),
      created_by: SAM,
      created_at: at(day),
      sync_seq: ++seq,
      flag: null,
      flag_multiple: null,
      flag_rate: null,
      held: false,
      ...more,
    },
  };
}

function decisionRow(
  id: string,
  meter: string,
  kind: string,
  reading: string | null,
  day: number,
  more: Record<string, Json> = {},
) {
  return {
    table: "meter_decision",
    row: {
      ...sync,
      id,
      site_id: SITE,
      meter_id: meter,
      kind,
      reading_id: reading,
      reason: null,
      created_by: SAM,
      created_at: at(day),
      effective_at: at(day),
      old_final: null,
      new_start: null,
      flag: null,
      flag_multiple: null,
      flag_rate: null,
      sync_seq: ++seq,
      ...more,
    },
  };
}

const people = [
  {
    table: "site_member",
    row: {
      ...sync,
      id: "m-sam",
      site_id: SITE,
      person_id: SAM,
      person_name: "Sam Ortiz",
      roles: ["Team lead"],
    },
  },
];

function pull(store: DeviceStore, rows: { table: string; row: object }[]) {
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: `c${++seq}`,
        more: false,
        rows: rows as never,
      },
    ],
  });
}

function openStore(rows: { table: string; row: object }[] = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-meters-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  pull(store, [
    meterRow(HOURS, "hours"),
    readingRow("r-1", HOURS, 100, 0),
    readingRow("r-2", HOURS, 120, 1),
    readingRow("r-3", HOURS, 140, 2),
    ...people,
    ...rows,
  ]);
  return store;
}

const hoursOf = (store: DeviceStore, at = now) => {
  const view = metersOf(store, SITE, ASSET, me, at).find(
    (m) => m.meter.id === HOURS,
  );
  assert.ok(view);
  return view;
};

describe("meters on the phone (#517)", () => {
  it("folds the synced rows with names, forecast and last confirmed", () => {
    const view = hoursOf(openStore());
    assert.equal(view.meter.name, "Run hours");
    assert.equal(view.summary.last_confirmed?.value, 140);
    assert.equal(view.average, 20);
    assert.equal(view.noForecast, null);
    assert.deepEqual(
      view.history.readings.map((r) => [r.id, r.actor_name, r.local]),
      [
        ["r-1", "Sam Ortiz", false],
        ["r-2", "Sam Ortiz", false],
        ["r-3", "Sam Ortiz", false],
      ],
    );
    assert.deepEqual(
      newestFirst(view.history.readings).map((r) => r.id),
      ["r-3", "r-2", "r-1"],
    );
  });

  it("names the program that sent a reading, whose membership a phone doesn't get (#1472)", () => {
    const { readings } = hoursOf(
      openStore([
        readingRow("r-4", HOURS, 160, 3, {
          created_by: "d07c2a52-0d0e-4b65-9a57-1f0d7c3b9a58",
          source: "sensor",
          stored_source: "api",
          program_name: "Shift Log",
        }),
      ]),
    ).history;
    const sent = readings.find((r) => r.id === "r-4");
    assert.deepEqual([sent?.actor_name, sent?.source], ["Shift Log", "api"]);
  });

  it("lists only this asset's meters, without deleted ones", () => {
    const store = openStore([
      meterRow(CYCLES, "counter"),
      meterRow("ad5c2a52-0d0e-4b65-9a57-1f0d7c3b9a55", "counter", {
        deleted_at: at(-1),
      }),
      meterRow("be6c2a52-0d0e-4b65-9a57-1f0d7c3b9a56", "counter", {
        asset_id: "cf7c2a52-0d0e-4b65-9a57-1f0d7c3b9a57",
      }),
    ]);
    assert.deepEqual(
      metersOf(store, SITE, ASSET, me, now)
        .map((m) => m.meter.id)
        .sort(),
      [HOURS, CYCLES].sort(),
    );
    const cycles = metersOf(store, SITE, ASSET, me, now).find(
      (m) => m.meter.id === CYCLES,
    );
    assert.equal(cycles?.history.readings.length, 0);
    assert.equal(cycles?.summary.last_confirmed, null);
    assert.equal(cycles?.noForecast, "few_readings");
  });

  it("projects linked PMs from synced readings and leaves an unused meter empty (#1129)", () => {
    const pm = {
      ...sync,
      site_id: SITE,
      asset_id: ASSET,
      id: "66de81a2-a6cc-4b72-bea2-1a64a6c9c4d5",
      code: "PM-0054",
      title: "Check shaft seal",
      mode: "fixed",
      urgency: "normal",
      cycle_index: 1,
      meter_id: HOURS,
      meter_interval: 200,
      start_reading: 0,
      next_due_reading: 200,
    };
    const store = openStore([
      meterRow(CYCLES, "counter"),
      readingRow("flagged-pump", HOURS, 10, 3, { flag: "lower" }),
      { table: "pm", row: pm },
      {
        table: "pm",
        row: {
          ...pm,
          id: "c3457d04-331d-4a32-ba51-0c7a9d30482b",
          deleted_at: at(3),
        },
      },
    ]);
    const view = hoursOf(store);
    assert.equal(view.average, 20);
    assert.deepEqual(planForecasts(view, "UTC", now), [
      { id: pm.id, text: "Check shaft seal · about Tue 8 Dec 2026" },
    ]);
    const stale = new Date(at(40));
    assert.deepEqual(planForecasts(hoursOf(store, stale), "UTC", stale), [
      { id: pm.id, text: "Check shaft seal" },
    ]);
    const unused = metersOf(store, SITE, ASSET, me, now).find(
      (entry) => entry.meter.id === CYCLES,
    );
    assert.deepEqual(unused?.history.pm_plans, []);
  });

  it("records offline on the phone, then shows Hum's copy once it syncs", () => {
    const store = openStore();
    const [id] = recordReadings(
      store,
      SITE,
      [{ meter_id: HOURS, value: 160 }],
      "scanned",
      new Date(start + 3 * DAY),
    );
    assert.ok(id);
    const queued = hoursOf(store);
    const mine = queued.history.readings.find((r) => r.id === id);
    assert.deepEqual(
      [mine?.local, mine?.sync, mine?.actor_name, mine?.source, mine?.flag],
      [true, "saved_on_device", "Robin Tech", "scanned", null],
    );
    assert.equal(queued.queued, 1);
    assert.equal(
      queued.summary.last_confirmed?.value,
      140,
      "Last confirmed stays Hum's until the reading syncs",
    );
    assert.deepEqual(
      store.outbox().map(({ change }) => [change.table, change.fields]),
      [
        [
          "meter_reading",
          {
            meter_id: HOURS,
            value: 160,
            source: "scanned",
            recorded_at: at(3),
          },
        ],
      ],
    );

    store.queueSaved();
    const [entry] = store.outbox();
    assert.ok(entry);
    store.markUploading([entry.change.change_id]);
    assert.equal(
      hoursOf(store).history.readings.find((r) => r.id === id)?.sync,
      "uploading",
    );
    store.applyReceipts([
      {
        change_id: entry.change.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions: {},
        conflicts: [],
      },
    ]);
    pull(store, [
      readingRow(id, HOURS, 160, 3, { created_by: me.id, source: "scanned" }),
    ]);
    const synced = hoursOf(store);
    const after = synced.history.readings.find((r) => r.id === id);
    assert.deepEqual(
      [after?.local, after?.sync, after?.status],
      [false, "synced", "confirmed"],
    );
    assert.equal(synced.queued, 0);
    assert.equal(synced.summary.last_confirmed?.value, 160);
  });

  it("flags a queued reading on the phone, and Hum's flag wins once it arrives", () => {
    const store = openStore();
    const [low, high] = recordReadings(
      store,
      SITE,
      [{ meter_id: HOURS, value: 90 }],
      "typed",
      new Date(start + 3 * DAY),
    ).concat(
      recordReadings(
        store,
        SITE,
        [{ meter_id: HOURS, value: 400 }],
        "typed",
        new Date(start + 3.5 * DAY),
      ),
    );
    assert.ok(low && high);
    const view = hoursOf(store);
    const byId = (id: string) => view.history.readings.find((r) => r.id === id);
    assert.deepEqual(
      [byId(low)?.flag, byId(low)?.status, byId(low)?.local],
      ["lower", "flagged", true],
    );
    assert.equal(byId(high)?.flag, "hours_per_day");
    assert.equal(
      view.summary.flagged,
      0,
      "only readings Hum holds wait for a check",
    );
    assert.deepEqual(toCheck(view), []);

    for (const { change } of store.outbox()) {
      store.queueSaved();
      store.markUploading([change.change_id]);
      store.applyReceipts([
        {
          change_id: change.change_id,
          outcome: "applied",
          record_version: 1,
          field_versions: {},
          conflicts: [],
        },
      ]);
    }
    pull(store, [
      readingRow(low, HOURS, 90, 3, { created_by: me.id }),
      readingRow(high, HOURS, 400, 3.5, {
        created_by: me.id,
        flag: "high_use",
        flag_multiple: 3,
        flag_rate: 520,
      }),
    ]);
    const synced = hoursOf(store);
    const after = (id: string) =>
      synced.history.readings.find((r) => r.id === id);
    assert.deepEqual(
      [after(low)?.flag, after(low)?.status],
      [null, "confirmed"],
      "Hum's check counts, not the phone's",
    );
    assert.deepEqual(
      [after(high)?.flag, after(high)?.flag_rate, after(high)?.local],
      ["high_use", 520, false],
    );
    assert.deepEqual(
      toCheck(synced).map((r) => r.id),
      [high],
    );
  });

  it("leaves a refused queued reading off the meter", () => {
    const store = openStore();
    recordReadings(store, SITE, [{ meter_id: HOURS, value: 150 }], "typed");
    store.queueSaved();
    const [entry] = store.outbox();
    assert.ok(entry);
    store.markUploading([entry.change.change_id]);
    store.applyReceipts([
      {
        change_id: entry.change.change_id,
        outcome: "refused",
        reason: "not_allowed",
      },
    ]);
    assert.equal(hoursOf(store).history.readings.length, 3);
  });

  it("folds a void and a rollover from synced decisions", () => {
    const store = openStore([
      readingRow("r-4", HOURS, 10, 3, { flag: "lower" }),
      readingRow("r-5", HOURS, 9_000, 3.2, { flag: "hours_per_day" }),
      decisionRow("d-1", HOURS, "rollover", "r-4", 3, {
        old_final: 150,
        new_start: 0,
      }),
      decisionRow("d-2", HOURS, "void", "r-5", 3.3, {
        reason: "Typed an extra zero",
      }),
    ]);
    const view = hoursOf(store);
    const status = (id: string) =>
      view.history.readings.find((r) => r.id === id)?.status;
    assert.deepEqual([status("r-4"), status("r-5")], ["confirmed", "void"]);
    assert.equal(view.summary.last_confirmed?.id, "r-4");
    assert.equal(view.summary.last_confirmed?.adjustment, -150);
    assert.deepEqual(
      view.history.decisions.map((d) => [d.kind, d.actor_name, d.reason]),
      [
        ["rollover", "Sam Ortiz", null],
        ["void", "Sam Ortiz", "Typed an extra zero"],
      ],
    );
    assert.equal(view.average, (150 - 100 + 10) / 3);
  });

  it("reads a late reason, a held reading and an old flag's multiple", () => {
    const store = openStore([
      readingRow("r-4", HOURS, 150, 2.5, { held: true }),
      readingRow("r-5", HOURS, 900, 3, { flag: "high_use" }),
      {
        table: "sync_conflict",
        row: {
          ...sync,
          id: "c-1",
          site_id: SITE,
          table_name: "meter_reading",
          record_id: "r-3",
          route: "review_queue",
          late_reason: "closed",
          sync_seq: ++seq,
        },
      },
    ]);
    const view = hoursOf(store);
    const reading = (id: string) =>
      view.history.readings.find((r) => r.id === id);
    assert.equal(reading("r-3")?.late_reason, "closed");
    assert.equal(reading("r-4")?.status, "held");
    assert.equal(reading("r-5")?.flag_multiple, 3);
  });

  it("skips blank fields and names bad ones", () => {
    const meters = [{ id: "a" }, { id: "b" }, { id: "c" }];
    assert.deepEqual(readingDraft(meters, { a: "14,298", b: " ", c: "" }), {
      entries: [{ meter_id: "a", value: 14_298 }],
      bad: [],
      filled: 1,
      ready: true,
    });
    const bad = readingDraft(meters, { a: "12", b: "1.2.3", c: "ten" });
    assert.deepEqual([bad.bad, bad.filled, bad.ready], [["b", "c"], 3, false]);
    assert.equal(readingDraft(meters, {}).ready, false);
  });

  it("gives each role its meter actions, recording offline only", () => {
    const roles = [
      ["Technician", false, true, false, false, "roles"],
      ["Team lead", false, true, true, false, "actions"],
      ["Planner", true, true, true, false, "actions"],
      ["Supervisor", true, true, true, false, "actions"],
      ["Storekeeper", true, false, false, false, "roles"],
      ["Manager", true, false, false, false, "roles"],
      ["Admin", true, false, false, true, "roles"],
      ["Viewer", false, false, false, false, "roles"],
    ] as const;
    for (const [role, edit, record, manage, flagAt, note] of roles) {
      const session = withRole(sampleSession, role);
      const online = phoneMeterActions(session, true, false);
      assert.deepEqual(
        [online.read, online.edit, online.record, online.manage, online.flagAt],
        [true, edit, record, manage, flagAt],
        role,
      );
      assert.equal(online.checkNote, note, role);
      const offline = phoneMeterActions(session, false, false);
      assert.deepEqual(
        [offline.edit, offline.record, offline.manage],
        [false, record, false],
        `${role} offline`,
      );
      assert.equal(
        offline.checkNote,
        manage ? "offline" : "roles",
        `${role} offline`,
      );
    }
    assert.equal(
      phoneMeterActions(withRole(sampleSession, "Requester"), true, false).read,
      false,
    );
  });

  it("keeps a retired asset's meters read-only", () => {
    const actions = phoneMeterActions(
      withRole(sampleSession, "Supervisor"),
      true,
      true,
    );
    assert.deepEqual(
      [
        actions.read,
        actions.editCopy,
        actions.edit,
        actions.record,
        actions.manage,
        actions.checkNote,
      ],
      [true, false, false, false, false, "none"],
    );
  });

  it("hides check and void offline and on readings still on the phone", () => {
    const store = openStore([
      readingRow("r-4", HOURS, 10, 3, { flag: "lower" }),
      decisionRow("d-1", HOURS, "void", "r-2", 3, { reason: "Wrong meter" }),
    ]);
    recordReadings(store, SITE, [{ meter_id: HOURS, value: 170 }], "typed");
    const view = hoursOf(store);
    const lead = withRole(sampleSession, "Team lead");
    const row = (id: string, online: boolean) => {
      const reading = view.history.readings.find((r) => r.id === id);
      assert.ok(reading);
      return readingRowActions(phoneMeterActions(lead, online, false), reading);
    };
    assert.deepEqual(row("r-4", true), {
      showActivity: true,
      void: true,
      check: true,
    });
    assert.deepEqual(row("r-4", false), {
      showActivity: true,
      void: false,
      check: false,
    });
    assert.deepEqual(row("r-2", true), {
      showActivity: false,
      void: false,
      check: false,
    });
    const mine = view.history.readings.find((r) => r.local);
    assert.ok(mine);
    assert.deepEqual(row(mine.id, true), {
      showActivity: false,
      void: false,
      check: false,
    });
    const tech = phoneMeterActions(
      withRole(sampleSession, "Technician"),
      true,
      false,
    );
    const flagged = view.history.readings.find((r) => r.id === "r-4");
    assert.ok(flagged);
    assert.deepEqual(readingRowActions(tech, flagged), {
      showActivity: true,
      void: false,
      check: false,
    });
  });

  it("filters readings by To check and Void", () => {
    const store = openStore([
      readingRow("r-4", HOURS, 10, 3, { flag: "lower" }),
      decisionRow("d-1", HOURS, "void", "r-2", 3, { reason: "Wrong meter" }),
    ]);
    const { readings } = hoursOf(store).history;
    assert.deepEqual(readingCounts(readings), { all: 4, flagged: 1, void: 1 });
    assert.deepEqual(
      filteredReadings(readings, "flagged").map((r) => r.id),
      ["r-4"],
    );
    assert.deepEqual(
      filteredReadings(readings, "void").map((r) => r.id),
      ["r-2"],
    );
    const clean = hoursOf(openStore()).history.readings;
    assert.deepEqual(filteredReadings(clean, "flagged"), []);
    assert.deepEqual(filteredReadings(clean, "void"), []);
  });
});

describe("meter writes that need a connection (#517)", () => {
  const ok: MeterAnswer<null> = { kind: "ok", value: null };
  const lost: MeterAnswer<null> = { kind: "unreachable" };

  it("reads Hum before offering a write whose answer was lost", async () => {
    const writer = meterWriter();
    let writes = 0;
    const write = async () => {
      writes++;
      return writes === 1 ? lost : ok;
    };
    let landed: "done" | "retry" | "unknown" = "unknown";
    const check = async () => landed;
    assert.deepEqual(await writer.run(write, check), {
      kind: "problem",
      problem: "unknown",
    });
    assert.equal(writer.checksFirst(), true);
    assert.deepEqual(await writer.run(write, check), {
      kind: "problem",
      problem: "unknown",
    });
    assert.equal(writes, 1, "nothing is sent again while Hum can't be read");
    landed = "done";
    assert.deepEqual(await writer.run(write, check), { kind: "done" });
    assert.equal(writes, 1, "a write that landed isn't sent twice");
    assert.equal(writer.checksFirst(), false);
  });

  it("sends again only when Hum shows the write didn't land", async () => {
    const writer = meterWriter();
    const answers = [lost, ok];
    let writes = 0;
    const write = async () => answers[writes++] ?? ok;
    await writer.run(write, async () => "retry");
    assert.deepEqual(await writer.run(write, async () => "retry"), {
      kind: "done",
    });
    assert.equal(writes, 2);
  });

  it("names a changed reading, a locked unit and other refusals", async () => {
    const refused =
      (error: string) => async (): Promise<MeterAnswer<null>> => ({
        kind: "refused",
        error: { error },
      });
    const none = async () => "retry" as const;
    const writer = meterWriter();
    assert.deepEqual(await writer.run(refused("meter_reading_changed"), none), {
      kind: "problem",
      problem: "reading_changed",
    });
    assert.deepEqual(await writer.run(refused("meter_unit_locked"), none), {
      kind: "problem",
      problem: "unit_locked",
    });
    assert.deepEqual(await writer.run(refused("role_refused"), none), {
      kind: "problem",
      problem: "failed",
    });
    assert.equal(writer.checksFirst(), false);
  });

  it("finds a landed decision or meter save by reading Hum", async () => {
    const decision = {
      kind: "void" as const,
      reading_id: "r-2",
      reason: "Wrong meter",
    };
    const history = (reason: string) => ({
      kind: "ok" as const,
      value: {
        meter: {
          id: HOURS,
          asset_id: ASSET,
          name: "Run hours",
          kind: "hours" as const,
          unit: "hr",
          flag_multiple: 3,
          created_at: at(-10),
        },
        pm_plans: [],
        readings: [],
        confirmed: [],
        last_confirmed: null,
        decisions: [
          {
            id: "d-1",
            kind: "void" as const,
            reading_id: "r-2",
            reason,
            actor_name: "Sam Ortiz",
            created_at: at(3),
            effective_at: at(3),
            old_final: null,
            new_start: null,
          },
        ],
      },
    });
    const api = (reason: string) => ({
      detail: async () => history(reason),
      list: async () => ({ kind: "ok" as const, value: [] }),
    });
    assert.equal(
      await recoverDecision(api("Wrong meter"), HOURS, decision)(),
      "done",
    );
    assert.equal(
      await recoverDecision(api("Other"), HOURS, decision)(),
      "retry",
    );
    assert.equal(
      await recoverDecision(
        { detail: async () => ({ kind: "unreachable" }) },
        HOURS,
        decision,
      )(),
      "unknown",
    );
    assert.equal(
      await recoverMeter(api(""), ASSET, HOURS, { name: "Run hours" })(),
      "done",
    );
    assert.equal(
      await recoverMeter(api(""), ASSET, HOURS, { name: "Engine hours" })(),
      "retry",
    );
    assert.equal(
      await recoverMeter(api(""), ASSET, null, { name: "Motor starts" })(),
      "unknown_add",
      "an add is never sent twice on a guess",
    );
  });
});
