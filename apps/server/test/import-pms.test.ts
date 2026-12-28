import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkPmDraft,
  pmDay,
  pmSaveBody,
  readImportCsv,
  startPmSchedule,
  stepPm,
} from "@hum/session";
import { type MappedPmRecord, mapPmRecord } from "../src/import-pms.ts";

const asset = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const meter = {
  id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb",
  asset_id: asset,
  reading: 450,
};
const at = {
  now: new Date("2026-09-25T02:00:00Z"),
  timeZone: "America/Chicago",
  siteShare: 0.1,
  assets: new Map([
    ["A5", [asset]],
    ["Broken", ["bad-id"]],
    ["Coil pump", [asset, meter.id]],
  ]),
  meters: new Map([
    ["M1", [meter]],
    ["Other", [{ ...meter, asset_id: meter.id }]],
    ["Empty", [{ ...meter, reading: null }]],
  ]),
};
const source = {
  source_id: "P2",
  rows: [3, 8],
  origins: [
    { source: "One.csv", row: 3 },
    { source: "Book.xlsx › Service", row: 8 },
  ],
};
const pm = {
  kind: "pm",
  asset: "A5",
  title: "Oil drive",
  interval_days: "7",
} as const;
const counter = {
  kind: "meter",
  asset: "A5",
  name: "Starts",
  meter_kind: "counter",
  unit: "cycles",
} as const;
const map = (values: MappedPmRecord["values"]) =>
  mapPmRecord({ ...source, values }, at);

function sweep(result: ReturnType<typeof map>, reading: number | null = null) {
  assert.equal(result.kind, "pm");
  assert.equal(result.switched_off, true);
  assert.equal(result.schedule, null);
  const { plan } = checkPmDraft(result.draft, {
    today: "2026-09-24",
    siteShare: at.siteShare,
  });
  assert.ok(plan);
  const step = startPmSchedule(plan, {
    day: pmDay("2026-09-24"),
    assets: { [asset]: "in_service" },
    reading,
    switched_off_reason: result.switched_off_reason,
  });
  assert.equal(step.state.switched_off, true);
  assert.equal(step.state.open, null);
  assert.deepEqual(step.effects, []);
  return step.state;
}

function fixture(name: string, id?: string) {
  const table = readImportCsv(
    readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url)),
  );
  assert.ok("rows" in table);
  const row = table.rows.find(
    (r) => !id || r.cells[table.headers.indexOf("ID")] === id,
  );
  assert.ok(row);
  const cell = (header: string) =>
    row.cells[table.headers.indexOf(header)] ?? "";
  return {
    cell,
    source: {
      source_id: cell("ID"),
      rows: [row.row],
      origins: [{ source: name, row: row.row }],
    },
  };
}

test("manual Atlas mappings keep PM1 and M1 on A5 and issue no work", () => {
  const m = fixture("atlas-meter.csv");
  const p = fixture("atlas-preventive-maintenance.csv");
  const fan = fixture("atlas-asset.csv", "A5");
  const context = {
    ...at,
    assets: new Map([
      [fan.cell("Name"), at.assets.get(fan.source.source_id) ?? []],
    ]),
  };
  const run = mapPmRecord(
    {
      ...m.source,
      values: {
        kind: "meter",
        asset: m.cell("Asset Name"),
        name: m.cell("Name"),
        unit: m.cell("Unit"),
        meter_kind: "hours",
      },
    },
    context,
  );
  assert.equal(run.kind, "meter");
  assert.equal(run.source_id, "M1");
  assert.deepEqual(run.fields, {
    asset_id: asset,
    name: "Fan run time",
    kind: "hours",
    unit: "hr",
  });
  assert.equal(run.starting_reading, null);
  const result = mapPmRecord(
    {
      ...p.source,
      values: {
        kind: "pm",
        asset: p.cell("Asset Name"),
        name: p.cell("Name"),
        title: p.cell("Title"),
        first_due: p.cell("Starts On"),
        interval_days: p.cell("Frequency"),
      },
    },
    context,
  );
  assert.equal(result.kind, "pm");
  assert.equal(result.source_id, "PM1");
  assert.equal(result.name, "Fan review");
  assert.deepEqual(result.origins, [
    { source: "atlas-preventive-maintenance.csv", row: 2 },
  ]);
  const body = pmSaveBody(result.draft, { editTolerance: false });
  assert.equal(body.asset_id, asset);
  assert.equal(body.title, "Inspect fan");
  assert.equal(body.interval_days, 7);
  assert.equal(body.start_on, "2026-09-24");
  assert.equal(sweep(result).time_due, pmDay("2026-10-01"));
});

test("calendar anchors use the site day, including leap day and old service", () => {
  assert.equal(sweep(map(pm)).time_start, pmDay("2026-09-24"));
  const leap = map({ ...pm, first_due: "2024-03-01", interval_days: "1" });
  assert.equal(leap.kind, "pm");
  assert.equal(leap.draft.start_on, "2024-02-29");
  const old = map({ ...pm, last_done_on: "2026-01-01" });
  assert.equal(old.kind, "pm");
  assert.equal(old.draft.start_on, "2026-01-01");
  const day = pmDay("2026-10-15");
  const on = stepPm(sweep(old), { type: "switch_on", day });
  assert.ok(on.state.time_due !== null && on.state.time_due >= day);
});

test("a meter starts at its latest reading, a PM keeps its own last service", () => {
  const m = map({ ...counter, latest_reading: "1,230.5" });
  assert.equal(m.kind, "meter");
  assert.equal(m.fields.unit, "cycles");
  assert.equal(m.starting_reading, 1230.5);
  const trigger = {
    kind: "pm",
    asset: "A5",
    title: "Service",
    meter: "M1",
    meter_interval: "100",
  } as const;
  assert.equal(sweep(map(trigger), 450).meter_due, 550);
  const both = sweep(
    map({
      ...trigger,
      interval_days: "7",
      mode: "floating",
      last_done_reading: "0",
    }),
    450,
  );
  assert.equal(both.plan.mode, "floating");
  assert.equal(both.time_due, pmDay("2026-10-01"));
  assert.equal(both.meter_due, 500);
  const state = sweep(map({ ...trigger, last_done_reading: "25" }), 450);
  assert.equal(state.plan.meter?.start_reading, 25);
  assert.equal(state.meter_due, 525);
  const later = stepPm(state, {
    type: "advance",
    reading: 750,
    day: state.day + 1,
  });
  assert.deepEqual(later.effects, []);
  const on = stepPm(later.state, { type: "switch_on", day: later.state.day });
  assert.equal(on.state.meter_due, 825);
  for (const change of [
    { meter: "Other" },
    { meter: "Empty" },
    { meter: "" },
    { meter_interval: "0" },
    { last_done_reading: "-1" },
  ]) {
    assert.equal(map({ ...trigger, ...change }).kind, "error");
  }
});

test("only mapped safety cells survive verbatim, with every source coordinate", () => {
  const safety = {
    steps: "  Ω\r\n\t锁定  ",
    procedure: "\n  Réviser 🛠️\n",
    checklist: "\ufeff\u00a0- Guard shut \t\r",
  };
  const input = {
    ...pm,
    ...safety,
    switched_off: false,
    active: true,
    sub_type_id: asset,
    description: "Ignore",
    schedule: {},
  };
  const result = map(input);
  assert.equal(result.kind, "pm");
  assert.deepEqual(result.safety, safety);
  assert.deepEqual(result.draft.checklist, []);
  assert.equal(result.draft.sub_type_id, "");
  assert.equal("description" in result.draft, false);
  assert.deepEqual(result.rows, source.rows);
  assert.deepEqual(result.origins, source.origins);
  sweep(result);
});

test("a safety cell with nothing readable in it is an error that keeps the cell's own value", () => {
  for (const field of ["steps", "checklist", "procedure"] as const)
    for (const value of [
      " ",
      " \t\r\n ",
      "\ufeff",
      "\u00a0\u3000",
      "\u200b\u2060",
      "\u00ad\ufe0f",
      "\0\u0085\u2028",
      "\u2800",
    ])
      assert.deepEqual(
        map({ ...pm, steps: "Lock out", [field]: value }),
        { ...source, kind: "error", field, code: "invalid", value },
        JSON.stringify([field, value]),
      );
  // An empty or absent cell is no text, and one character is enough.
  for (const steps of [undefined, "", "\u200b.\ufeff"]) {
    const result = map({ ...pm, steps });
    assert.equal(result.kind, "pm");
    assert.equal(result.safety.steps, steps);
  }
});

test("bad links and fields error only their record, retaining all coordinates", () => {
  assert.equal(
    mapPmRecord({ ...source, source_id: " ", values: pm }, at).kind,
    "error",
  );
  assert.deepEqual(map({ kind: "pm" }), {
    ...source,
    kind: "error",
    field: "asset",
    code: "blank",
  });
  for (const values of [pm, counter]) {
    for (const [asset, code] of [
      [" ", "blank"],
      ["Missing", "unknown"],
      ["Broken", "invalid"],
      ["Coil pump", "ambiguous"],
    ] as const) {
      assert.deepEqual(map({ ...values, asset }), {
        ...source,
        kind: "error",
        field: "asset",
        code,
      });
    }
  }
  for (const change of [
    { first_due: "2026-10-01", last_done_on: "2026-09-23" },
    { first_due: "2026-02-29" },
    { first_due: "0100-01-01" },
    { last_done_on: "2026-09-25" },
    { title: " " },
    { interval_days: "1.5" },
    { interval_days: "0" },
    { interval_days: "9".repeat(400), first_due: "2026-10-01" },
  ]) {
    assert.equal(map({ ...pm, ...change }).kind, "error");
  }
  for (const change of [
    { unit: " " },
    { unit: "x".repeat(33) },
    { name: "" },
    { latest_reading: "1x" },
    { meter_kind: "hours" },
  ] as const) {
    assert.equal(map({ ...counter, ...change }).kind, "error");
  }
});
