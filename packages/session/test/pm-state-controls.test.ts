import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type PmRow,
  pmControlRefusal,
  pmControlRefusalText,
  pmPlannerFlag,
  pmStaleRows,
  pmSwitchConfirm,
  pmSwitchedOff,
  pmSwitchedOffText,
  pmSwitchOffer,
  pmView,
  readPmRow,
} from "../src/index.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const row = (n: number, over: Record<string, unknown> = {}): PmRow => {
  const pm = readPmRow({
    id: uuid(n),
    site_id: uuid(900),
    asset_id: uuid(800),
    code: `PM-000${n}`,
    title: `Sample check ${n}`,
    mode: "fixed",
    interval_days: 10,
    lead_days: 4,
    start_on: "2026-01-01",
    next_due_on: "2026-03-02",
    urgency: "normal",
    cycle_index: 3,
    version: 1,
    switched_off: false,
    asset_state: "in_service",
    needs_attention: true,
    last_completed_on: `2026-02-0${n}`,
    open_work_order: null,
    ...over,
  });
  assert.ok(pm);
  return pm;
};

const view = (pm: PmRow, open = false) =>
  pmView(pm, {
    assetState: pm.asset_state ?? "in_service",
    siteShare: 0.1,
    open: open
      ? {
          id: uuid(700),
          code: "WO-0001",
          status: "approved",
          cycle_index: 3,
          due_on: "2026-03-02",
          version: 1,
          on_time_from: null,
          on_time_through: null,
          group_key: null,
        }
      : null,
    last: null,
  });

const off = {
  switched_off: true,
  switched_off_reason: "Seasonal shutdown",
  switched_off_by_name: "Sample Planner",
  switched_off_at: "2026-02-08T16:41:00.000Z",
  switched_off_by_import: false,
};

it("offers the switch only online, to people who build PMs, on a PM that hasn't ended", () => {
  const on = view(row(1));
  assert.equal(pmSwitchOffer(on, { build: true }, true), "off");
  assert.equal(pmSwitchOffer(on, { build: true }, false), null);
  assert.equal(pmSwitchOffer(on, { build: false }, true), null);
  const paused = view(row(1, { ...off, asset_state: "out_of_service" }));
  assert.equal(paused.state, "paused");
  assert.equal(pmSwitchOffer(paused, { build: true }, true), "on");
  const ended = view(row(1, { asset_state: "retired" }));
  assert.equal(pmSwitchOffer(ended, { build: true }, true), null);
});

it("names a person only when a person switched the PM off, paused or not", () => {
  assert.equal(pmSwitchedOff(row(1)), null);
  const person = pmSwitchedOff(row(1, { ...off, asset_state: "in_storage" }));
  assert.ok(person);
  assert.deepEqual(pmSwitchedOffText(person, "8 Feb 2026, 10:41 AM"), {
    title: "Switched off by Sample Planner",
    body: "8 Feb 2026, 10:41 AM · Seasonal shutdown. Hum creates no new work orders while this PM is switched off.",
  });
  const byHum = pmSwitchedOff(
    row(1, { ...off, switched_off_by_name: "system:pm" }),
  );
  assert.ok(byHum);
  assert.equal(pmSwitchedOffText(byHum, null).title, "Switched off by Hum");
  const stopped = pmSwitchedOff(
    row(1, { ...off, switched_off_reason: "Line is scrapped." }),
  );
  assert.ok(stopped);
  assert.match(
    pmSwitchedOffText(stopped, null).body,
    /^Line is scrapped\. Hum/,
  );
  const imported = pmSwitchedOff(
    row(1, {
      ...off,
      switched_off_reason: "import",
      switched_off_by_import: true,
    }),
  );
  assert.ok(imported);
  assert.equal(
    pmSwitchedOffText(imported, null).title,
    "Imported switched off for review",
  );
  const copied = pmSwitchedOff(
    row(1, {
      ...off,
      not_switched_on_yet: true,
      copied_from_type_name: "Conveyor",
    }),
  );
  assert.ok(copied);
  const words = pmSwitchedOffText(copied, "8 Feb 2026, 10:41 AM");
  assert.equal(
    words.body,
    "Copied from Conveyor defaults · not switched on yet",
  );
  assert.doesNotMatch(words.title + words.body, /Sample Planner/);
});

it("flags an open order only while its asset pauses the PM", () => {
  const stopped = { asset_state: "out_of_service" };
  assert.equal(pmPlannerFlag(view(row(1, stopped), true)), "out_of_service");
  assert.equal(pmPlannerFlag(view(row(1, stopped))), null);
  assert.equal(pmPlannerFlag(view(row(1, off), true)), null);
});

it("lists the PMs the server flags, longest wait first, with one action each", () => {
  const order = {
    id: uuid(700),
    code: "WO-0001",
    status: "approved",
    pm_cycle_index: 3,
    pm_due_on: "2026-03-02",
  };
  const pms = [
    row(5),
    row(2, { needs_attention: false }),
    row(4, { open_work_order: order, open_due_on: "2026-03-02" }),
    row(3, off),
    row(1, { asset_state: "out_of_service" }),
  ];
  const planner = { may: { apply: true }, online: true };
  assert.deepEqual(
    pmStaleRows(pms, planner).map((r) => [r.pm.code, r.state, r.action.kind]),
    [
      ["PM-0001", "paused", "none"],
      ["PM-0003", "switched_off", "none"],
      ["PM-0004", "on", "open_order"],
      ["PM-0005", "on", "raise"],
    ],
  );
  for (const at of [
    { may: { apply: false }, online: true },
    { may: { apply: true }, online: false },
  ])
    assert.equal(
      pmStaleRows(pms, at).some((r) => r.action.kind === "raise"),
      false,
    );
});

it("says an open order keeps its status and due point before a switch-off", () => {
  const order = { code: "WO-0001", status: "scheduled", due: "2 Mar" } as const;
  assert.deepEqual(
    pmSwitchConfirm("off", { order, pausedBy: null, startsToday: false }).body,
    [
      "WO-0001 stays open · Scheduled · Due 2 Mar.",
      "Future cycles due while switched off create no work and are excluded from compliance.",
    ],
  );
  assert.match(
    pmSwitchConfirm("on", {
      order,
      pausedBy: "in_storage",
      startsToday: true,
    }).body.join(" "),
    /starts today.*asset is In storage/,
  );
});

it("explains every refusal about the PM's state, and leaves the rest to the client", () => {
  assert.equal(pmControlRefusal("pm_work_order_open"), "open_order");
  assert.equal(pmControlRefusal("role_refused"), null);
  assert.equal(pmControlRefusal("toString"), null);
  assert.match(pmControlRefusalText("paused"), /asset isn’t in service/);
  const unapproved = pmControlRefusal("pm_procedures_unapproved");
  assert.ok(unapproved);
  assert.match(pmControlRefusalText(unapproved), /must approve every safety/);
  const missing = pmControlRefusal("pm_procedures_missing");
  assert.ok(missing);
  assert.match(pmControlRefusalText(missing), /can’t make work orders/);
});

it("offers no raise on a stale meter PM whose order the reader can't see (#519)", () => {
  const meter = {
    interval_days: null,
    lead_days: null,
    start_on: null,
    meter_id: uuid(600),
    meter_interval: 500,
    start_reading: 0,
  };
  const at = { may: { apply: true }, online: true };
  const action = (over: Record<string, unknown>) =>
    pmStaleRows([row(1, { ...meter, next_due_on: null, ...over })], at)[0]
      ?.action.kind;
  assert.equal(action({ open_due_reading: 500 }), "none");
  assert.equal(action({ open_due_reading: null }), "raise");
});
