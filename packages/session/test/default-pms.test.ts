import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale } from "@hum/i18n";
import {
  addDefaultPmStep,
  assetPmDetail,
  assetPmSwitchLabel,
  assetPms,
  defaultPmChanges,
  defaultPmFieldOf,
  defaultPmFormDirty,
  defaultPmFormOf,
  defaultPmFormProblems,
  defaultPmInputOf,
  defaultPmProblemSummary,
  defaultPmRemoveLine,
  defaultPmShortLine,
  defaultPmText,
  defaultPmTimingLine,
  editDefaultPmStep,
  moveDefaultPmStep,
  newDefaultPmForm,
  type PmRow,
  readPmRow,
  removeDefaultPmStep,
  showMore,
  undoDefaultPmStepRemoval,
} from "../src/index.ts";

const monthly = {
  title: "Monthly belt and guard check",
  interval_days: 30,
  lead_days: 3,
  steps: ["One", "Two", "Three", "Four", "Five", "Six"],
};

describe("default PM words", () => {
  it("says the timing in full and short", () => {
    assert.equal(
      defaultPmTimingLine(monthly),
      "Every 30 days · Work order opens 3 days before it is due · 6 steps",
    );
    assert.equal(
      defaultPmShortLine(monthly),
      "Every 30 days · Opens 3 days before · 6 steps",
    );
    assert.equal(
      defaultPmTimingLine({ interval_days: 1, lead_days: 0, steps: [] }),
      "Every day · Work order opens 0 days before it is due · No steps",
    );
    assert.equal(
      defaultPmRemoveLine(monthly, "Northfield Foods"),
      "Every 30 days · 6 steps · Shared across Northfield Foods",
    );
  });

  it("says what adding, editing and removing changes for many, one and no assets", () => {
    const at = (assets: number) => ({
      type: "Conveyor",
      organisation: "Northfield Foods",
      assets,
    });
    assert.deepEqual(defaultPmChanges("add", at(611)), [
      "Every Conveyor asset added from now on gets a copy of this PM, switched off. Nothing is due until a planner switches it on.",
      "The 611 Conveyor assets across Northfield Foods keep the PMs they have. Nothing is added to them.",
    ]);
    assert.equal(
      defaultPmChanges("add", at(1))[1],
      "The 1 Conveyor asset across Northfield Foods keeps the PMs it has. Nothing is added to it.",
    );
    assert.deepEqual(defaultPmChanges("edit", at(611)), [
      "Conveyor assets added from now on get this PM as saved here, switched off.",
      "Copies already on the 611 Conveyor assets across Northfield Foods keep their own title, timing and steps.",
    ]);
    assert.equal(
      defaultPmChanges("edit", at(1))[1],
      "A copy already on the 1 Conveyor asset across Northfield Foods keeps its own title, timing and steps.",
    );
    assert.deepEqual(defaultPmChanges("remove", at(611)), [
      "Conveyor assets added from now on no longer get this PM.",
      "Copies already on the 611 Conveyor assets across Northfield Foods stay as they are, switched on or off. No work order is closed or removed.",
    ]);
    for (const change of ["add", "edit", "remove"] as const)
      assert.equal(defaultPmChanges(change, at(0)).length, 1);
  });

  it("leaves the last intro sentence out on phones and the empty list's offer for readers", () => {
    assert.match(
      defaultPmText.intro("Conveyor", { phone: false }),
      /Default PMs repeat by time only\.$/,
    );
    assert.doesNotMatch(
      defaultPmText.intro("Conveyor", { phone: true }),
      /repeat by time/,
    );
    assert.equal(
      defaultPmText.emptyBody("Pump", { mayEdit: false }),
      "New Pump assets start with no PMs.",
    );
    assert.equal(
      defaultPmText.emptyBody("Pump", { mayEdit: true }),
      "New Pump assets start with no PMs. Add one here and every new Pump asset gets a copy, switched off.",
    );
    assert.equal(
      defaultPmText.assetFoot(1, 2, { maySwitch: true }),
      "1 on · 2 switched off · Switching on asks you to confirm with the PM title and ID",
    );
    assert.equal(
      defaultPmText.assetFoot(1, 2, { maySwitch: false }),
      "1 on · 2 switched off",
    );
    assert.equal(
      defaultPmText.assetStartingPoints({ mayBuild: false }),
      defaultPmText.startingPoints(),
    );
  });

  it("goes through the catalog", () => {
    const pseudo = inLocale("pseudo", () => defaultPmTimingLine(monthly));
    assert.notEqual(pseudo, defaultPmTimingLine(monthly));
  });
});

describe("default PM form", () => {
  it("edits, moves, removes and puts back steps by key", () => {
    let form = defaultPmFormOf({ ...monthly, steps: ["A", "B", "C"] });
    const [a, b, c] = form.steps.map((s) => s.key);
    form = moveDefaultPmStep(form, c as string, "up");
    assert.deepEqual(
      form.steps.map((s) => s.text),
      ["A", "C", "B"],
    );
    assert.equal(moveDefaultPmStep(form, a as string, "up"), form);
    form = editDefaultPmStep(form, b as string, "B2");
    form = removeDefaultPmStep(form, a as string);
    form = removeDefaultPmStep(form, b as string);
    assert.deepEqual(
      form.steps.map((s) => s.text),
      ["C"],
    );
    form = undoDefaultPmStepRemoval(form);
    form = undoDefaultPmStepRemoval(form);
    assert.deepEqual(
      form.steps.map((s) => [s.key, s.text]),
      [
        [a, "A"],
        [c, "C"],
        [b, "B2"],
      ],
    );
    form = addDefaultPmStep(form);
    assert.equal(new Set(form.steps.map((s) => s.key)).size, 4);
  });

  it("knows when something was typed", () => {
    const blank = newDefaultPmForm();
    assert.equal(defaultPmFormDirty(blank, null), false);
    assert.equal(defaultPmFormDirty(addDefaultPmStep(blank), null), false);
    assert.equal(defaultPmFormDirty({ ...blank, title: "x" }, null), true);
    const saved = defaultPmFormOf(monthly);
    assert.equal(defaultPmFormDirty(saved, monthly), false);
    assert.equal(
      defaultPmFormDirty(moveDefaultPmStep(saved, "s2", "up"), monthly),
      true,
    );
    assert.equal(defaultPmFormDirty({ ...saved, lead: "4" }, monthly), true);
  });

  it("sends trimmed text and whole days", () => {
    const form = addDefaultPmStep({
      ...defaultPmFormOf(monthly),
      title: "  Weekly  ",
      interval: " 7 ",
      lead: "2",
    });
    assert.deepEqual(defaultPmInputOf(form), {
      title: "Weekly",
      interval_days: 7,
      lead_days: 2,
      steps: monthly.steps,
    });
    assert.ok(
      Number.isNaN(defaultPmInputOf({ ...form, lead: "1.5" }).lead_days),
    );
  });

  it("lists problems in field order with their words", () => {
    const at = {
      typeName: "Conveyor",
      others: [{ id: "p1", title: "Monthly belt and guard check" }],
    };
    const problems = defaultPmFormProblems(
      { ...newDefaultPmForm(), interval: "30", lead: "45" },
      at,
    );
    assert.deepEqual(
      problems.map((p) => [p.field, p.message]),
      [
        ["title", "Enter a PM title"],
        [
          "lead",
          "Must be fewer days than the repeat. This PM repeats every 30 days.",
        ],
      ],
    );
    assert.equal(
      defaultPmProblemSummary(problems),
      "2 things to fix: PM title, Work order opens",
    );
    const taken = defaultPmFormProblems(
      { ...defaultPmFormOf(monthly), interval: "", lead: "x" },
      at,
    );
    assert.deepEqual(
      taken.map((p) => p.message),
      [
        "Conveyor already has a default PM with this title",
        "Enter a whole number of days, 1 or more.",
        "Enter a whole number of days, 0 or more.",
      ],
    );
    assert.deepEqual(
      defaultPmFormProblems(defaultPmFormOf(monthly), {
        ...at,
        currentId: "p1",
      }),
      [],
    );
  });

  it("finds the field a server problem names", () => {
    assert.equal(defaultPmFieldOf("pm.lead_days"), "lead");
    assert.equal(defaultPmFieldOf("pm.steps"), "steps");
    assert.equal(defaultPmFieldOf("name"), null);
  });
});

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ASSET = uuid(800);
const TYPE = uuid(700);

const pm = (n: number, over: Record<string, unknown> = {}): PmRow => {
  const row = readPmRow({
    id: uuid(n),
    site_id: uuid(900),
    asset_id: ASSET,
    code: `PM-023${n}`,
    title: `Check ${n}`,
    mode: "fixed",
    interval_days: 30,
    lead_days: 3,
    start_on: "2026-12-12",
    next_due_on: "2027-01-11",
    urgency: "normal",
    cycle_index: 0,
    version: 1,
    switched_off: false,
    checklist: [],
    ...over,
  });
  assert.ok(row);
  return row;
};

const copy = (
  n: number,
  position: number,
  over: Record<string, unknown> = {},
) =>
  pm(n, {
    copied_from_type_id: TYPE,
    copied_from_type_name: "Conveyor",
    copied_position: position,
    switched_off: true,
    not_switched_on_yet: true,
    next_due_on: null,
    ...over,
  });

describe("an asset's PMs", () => {
  const types = [{ id: TYPE, name: "Conveyor", frequentCheck: false }];

  it("puts copies first in the type's order, then the others, and counts by switched off", () => {
    const view = assetPms(
      [
        pm(1),
        copy(2, 2),
        copy(3, 1, { switched_off: false, not_switched_on_yet: false }),
        pm(4, { asset_id: uuid(801) }),
      ],
      ASSET,
      types,
    );
    assert.deepEqual(
      view.rows.map((r) => r.id),
      [uuid(3), uuid(2), uuid(1)],
    );
    assert.equal(view.on, 2);
    assert.equal(view.off, 1);
    assert.deepEqual(view.copiedFrom, { id: TYPE, name: "Conveyor" });
    assert.equal(view.sharedSource, null);
  });

  it("drops the copied-from type once every copy was switched on", () => {
    const view = assetPms(
      [copy(1, 1, { not_switched_on_yet: false })],
      ASSET,
      types,
    );
    assert.equal(view.copiedFrom, null);
  });

  it("keeps the frequent-check note while a copy comes from a type that carries it", () => {
    const frequent = [{ ...types[0], frequentCheck: true }] as typeof types;
    const on = copy(1, 1, { switched_off: false, not_switched_on_yet: false });
    assert.equal(assetPms([on], ASSET, frequent).frequentCheck, true);
    assert.equal(assetPms([pm(2)], ASSET, frequent).frequentCheck, false);
    assert.equal(assetPms([on], ASSET, types).frequentCheck, false);
  });

  it("accepts a meter PM", () => {
    const meter = pm(5, {
      interval_days: null,
      lead_days: null,
      start_on: null,
      next_due_on: null,
      meter_id: uuid(600),
      meter_interval: 500,
      start_reading: 0,
    });
    assert.equal(assetPms([meter], ASSET, types).rows.length, 1);
  });

  it("groups new copies only while they all share an origin and switch state", () => {
    const fresh = [copy(1, 1), copy(2, 2)];
    const { sharedSource } = assetPms(fresh, ASSET, types);
    assert.equal(
      sharedSource,
      "Copied from Conveyor defaults · not switched on yet",
    );
    const format = { today: "2026-12-14", reading: String, sharedSource };
    assert.equal(
      assetPmDetail(copy(1, 1), null, format),
      "Every 30 days · No steps",
    );
    assert.equal(assetPms([...fresh, pm(3)], ASSET, types).sharedSource, null);
    assert.equal(
      assetPms(
        [...fresh, copy(3, 3, { copied_from_type_id: uuid(998) })],
        ASSET,
        types,
      ).sharedSource,
      null,
    );
    assert.equal(
      assetPms(
        [...fresh, copy(3, 3, { not_switched_on_yet: false })],
        ASSET,
        types,
      ).sharedSource,
      null,
    );
  });

  it("says each row's line", () => {
    const format = {
      today: "2026-12-14",
      reading: (value: number, unit: string) => `${value} ${unit}`,
    };
    assert.equal(
      assetPmDetail(copy(1, 1), null, format),
      "Every 30 days · No steps · Copied from Conveyor defaults · not switched on yet",
    );
    assert.equal(
      assetPmDetail(pm(2), null, format),
      "Every 30 days · No steps · Next due Mon 11 Jan 2027",
    );
    assert.equal(
      assetPmDetail(pm(2, { next_due_on: "2026-12-21" }), null, format),
      "Every 30 days · No steps · Next due Mon 21 Dec",
    );
    assert.equal(
      assetPmSwitchLabel("on", {
        title: "Quarterly roller check",
        code: "PM-0232",
      }),
      "Switch on Quarterly roller check, PM-0232",
    );
  });
});

describe("show more", () => {
  it("shows ten, then up to ten more", () => {
    const items = Array.from({ length: 14 }, (_, i) => i);
    assert.deepEqual(showMore(items, 10), {
      visible: items.slice(0, 10),
      more: 4,
    });
    assert.equal(showMore(Array.from({ length: 30 }), 10).more, 10);
    assert.equal(showMore(items, 20).more, 0);
    assert.equal(showMore(items, 3, Infinity).more, 11);
  });
});
