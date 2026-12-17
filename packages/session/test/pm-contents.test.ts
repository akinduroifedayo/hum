import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChecklistStepFields } from "../src/checklist.ts";
import {
  addPmPart,
  addPmStep,
  editPmPart,
  editPmStep,
  insertPmTemplate,
  movePmSection,
  movePmStep,
  pmAfterSave,
  pmApplyBody,
  pmApplyRefusal,
  pmChecklistLine,
  pmChecklistSections,
  pmContentsOf,
  pmInstructionsLine,
  pmPartDraftsOf,
  pmPartsLine,
  pmVersionIntervalNote,
  readPmPlannedParts,
  readPmVersion,
  readPmVersions,
  removePmPart,
  removePmStep,
  renamePmSection,
} from "../src/pm-contents.ts";
import { intervalVersionNote } from "../src/pm-interval-proposal.ts";
import {
  checkPmDraft,
  newPmDraft,
  type PmOpenOrder,
  pmDraftOf,
  pmSaveBody,
  readPm,
  readPmOpenOrder,
} from "../src/pms.ts";

const SITE = "11111111-1111-4111-8111-111111111111";
const PUMP = "22222222-2222-4222-8222-222222222222";
const PM = "44444444-4444-4444-8444-000000000001";
const ORDER = "55555555-5555-4555-8555-555555555555";

const step = (
  title: string,
  section = "",
  over: Partial<ChecklistStepFields> = {},
): ChecklistStepFields => ({
  section,
  kind: "pass_fail",
  title,
  required: false,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
  ...over,
});

const titles = (steps: readonly ChecklistStepFields[]) =>
  steps.map((s) => s.title);

describe("the checklist draft", () => {
  const base = [
    step("Check intake grille", "Intake"),
    step("Record filter condition", "Intake", { kind: "note" }),
    step("Read differential pressure", "Pressure", {
      kind: "reading",
      reading_min: 0,
      reading_max: 5,
      reading_unit: "kPa",
    }),
  ];

  it("adds a step at the end of its own section", () => {
    const added = addPmStep(base, step("  Check housing seal ", "Intake"));
    assert.deepEqual(titles(added), [
      "Check intake grille",
      "Record filter condition",
      "Check housing seal",
      "Read differential pressure",
    ]);
    assert.deepEqual(
      pmChecklistSections(added).map((s) => [s.name, s.steps.length]),
      [
        ["Intake", 3],
        ["Pressure", 1],
      ],
    );
    assert.equal(titles(addPmStep(base, step("Log", "Close")))[3], "Log");
  });

  it("edits in place and moves a step whose section changed", () => {
    const edited = editPmStep(base, 0, step("Check grille", "Intake"));
    assert.equal(edited[0]?.title, "Check grille");
    const moved = editPmStep(base, 0, step("Check grille", "Pressure"));
    assert.deepEqual(titles(moved), [
      "Record filter condition",
      "Read differential pressure",
      "Check grille",
    ]);
    assert.deepEqual(titles(removePmStep(base, 1)), [
      "Check intake grille",
      "Read differential pressure",
    ]);
  });

  it("moves steps only within their section, and sections whole", () => {
    assert.deepEqual(titles(movePmStep(base, 0, 1)).slice(0, 2), [
      "Record filter condition",
      "Check intake grille",
    ]);
    assert.deepEqual(movePmStep(base, 1, 1), base);
    assert.deepEqual(movePmStep(base, 0, -1), base);
    assert.deepEqual(titles(movePmSection(base, "Pressure", -1)), [
      "Read differential pressure",
      "Check intake grille",
      "Record filter condition",
    ]);
    const joined = renamePmSection(base, "Pressure", " Intake ");
    assert.equal(pmChecklistSections(joined).length, 1);
  });

  it("copies a template's steps after its own, within the step limit", () => {
    const template = { steps: [step("Grease bearings", "Drive")] };
    const copied = insertPmTemplate(base, template);
    assert.equal(copied?.length, 4);
    assert.notEqual(copied?.[3], template.steps[0]);
    const full = Array.from({ length: 200 }, (_, i) => step(`Step ${i}`));
    assert.equal(insertPmTemplate(full, template), null);
  });
});

describe("planned parts", () => {
  it("adds, edits and removes typed rows", () => {
    let parts = addPmPart([]);
    assert.deepEqual(parts, [{ name: "", quantity: "1" }]);
    parts = editPmPart(parts, 0, { name: "Intake filter", quantity: "2" });
    parts = addPmPart(parts);
    assert.equal(removePmPart(parts, 1).length, 1);
  });

  it("names the first problem and its row, as the server does", () => {
    const ok = pmContentsOf({
      checklist: [step(" Check grille ")],
      parts: [{ name: " Intake filter ", quantity: "2" }],
    });
    assert.deepEqual(ok, {
      checklist: [step("Check grille")],
      parts: [{ name: "Intake filter", quantity: 2 }],
    });
    assert.deepEqual(
      pmContentsOf({
        checklist: [],
        parts: [
          { name: "Intake filter", quantity: "1" },
          { name: "Belt", quantity: "0" },
        ],
      }),
      { field: "parts", problem: "quantity", index: 1 },
    );
    assert.deepEqual(
      pmContentsOf({ checklist: [], parts: [{ name: " ", quantity: "1" }] }),
      { field: "parts", problem: "part_name_blank", index: 0 },
    );
    assert.deepEqual(
      pmContentsOf({ checklist: [], parts: [{ name: "Belt", quantity: "x" }] }),
      { field: "parts", problem: "quantity", index: 0 },
    );
    assert.deepEqual(
      pmContentsOf({
        checklist: [step("Fine"), step("Read", "", { reading_min: 1 })],
        parts: [],
      }),
      { field: "checklist", problem: "reading_only", index: 1 },
    );
  });
});

describe("the PM draft carries its contents", () => {
  const today = "2026-11-14";
  const filled = {
    ...newPmDraft(today, PUMP),
    title: "Inspect air intake and filters",
    interval_days: "30",
    lead_days: "7",
  };

  it("reads both from a row and sends both in one save", () => {
    const pm = readPm({
      id: PM,
      site_id: SITE,
      code: "PM-0142",
      asset_id: PUMP,
      title: "Inspect air intake and filters",
      mode: "fixed",
      interval_days: 30,
      start_on: today,
      lead_days: 7,
      urgency: "normal",
      cycle_index: 1,
      version: 4,
      checklist: [step("Check intake grille", "Intake")],
      parts: [{ name: "Intake filter", quantity: 2 }],
    });
    assert.ok(pm);
    const draft = pmDraftOf(pm);
    assert.deepEqual(draft.parts, [{ name: "Intake filter", quantity: "2" }]);
    const body = pmSaveBody(
      {
        ...draft,
        parts: [...draft.parts, { name: "Gasket", quantity: "1.5" }],
      },
      { editTolerance: false, current: pm },
    );
    assert.equal(body.version, 4);
    assert.deepEqual(body.checklist, [step("Check intake grille", "Intake")]);
    assert.deepEqual(body.parts, [
      { name: "Intake filter", quantity: 2 },
      { name: "Gasket", quantity: 1.5 },
    ]);
  });

  it("keeps an unreadable stored value from breaking the row", () => {
    const pm = readPm({
      id: PM,
      site_id: SITE,
      asset_id: PUMP,
      title: "T",
      mode: "fixed",
      interval_days: 30,
      start_on: today,
      lead_days: 7,
      urgency: "normal",
      cycle_index: 1,
      version: 1,
      checklist: "nope",
      parts: [{ name: "x" }],
    });
    assert.deepEqual(pm?.checklist, []);
    assert.deepEqual(pm?.parts, []);
  });

  it("is not ready while a part is wrong", () => {
    const at = { today, siteShare: 0.1 };
    assert.equal(checkPmDraft(filled, at).ok, true);
    const check = checkPmDraft(
      { ...filled, parts: [{ name: "Belt", quantity: "" }] },
      at,
    );
    assert.equal(check.ok, false);
    assert.deepEqual(check.contents, {
      field: "parts",
      problem: "quantity",
      index: 0,
    });
    assert.ok(check.plan, "the schedule preview still works");
  });
});

describe("summaries", () => {
  it("counts steps and names sections", () => {
    assert.equal(pmChecklistLine([]), "No steps");
    assert.equal(pmChecklistLine([step("A")]), "1 step");
    assert.equal(
      pmChecklistLine([
        step("A", "Intake"),
        step("B", "Pressure"),
        step("C", "Intake"),
        step("D"),
      ]),
      "4 steps · Intake / Pressure",
    );
  });

  it("names the first part and counts the rest", () => {
    assert.equal(pmPartsLine([]), "No planned parts");
    assert.equal(
      pmPartsLine([{ name: "Intake filter", quantity: 2 }]),
      "2 × Intake filter",
    );
    assert.equal(
      pmPartsLine([
        { name: "Intake filter", quantity: "2" },
        { name: "Gasket", quantity: "1" },
      ]),
      "2 × Intake filter and 1 more",
    );
  });

  it("says which instruction version is issued", () => {
    assert.equal(pmInstructionsLine([]), "No work instructions");
    assert.equal(
      pmInstructionsLine([
        { title: "Compressor intake isolation", safety: true, number: 2 },
      ]),
      "Compressor intake isolation · Version 2 · Approved safety procedure",
    );
    assert.equal(
      pmInstructionsLine([
        { title: "Lockout", safety: true, number: null },
        { title: "Filter guide", safety: false, number: 1 },
      ]),
      "Lockout · Safety procedure not approved yet and 1 more",
    );
  });
});

describe("versions", () => {
  const entry = (number: number) => ({
    id: `66666666-6666-4666-8666-00000000000${number}`,
    number,
    created_at: "2026-12-08T15:41:00.000Z",
    created_by: "77777777-7777-4777-8777-777777777777",
    created_by_name: "Morgan Bell",
  });

  it("lists newest first and refuses a bad row", () => {
    const list = readPmVersions({ versions: [entry(1), entry(3), entry(2)] });
    assert.deepEqual(
      list?.map((v) => v.number),
      [3, 2, 1],
    );
    assert.equal(readPmVersions({ versions: [{ number: 1 }] }), null);
  });

  it("notes the approved interval proposal, and reads a version without one", () => {
    const approved = {
      id: "32d7",
      from_interval_days: 90,
      to_interval_days: 60,
      from_meter_interval: null,
      to_meter_interval: null,
      meter: null,
      approved_by_name: "Alex Rivera",
      approved_at: "2026-12-14T11:20:00.000Z",
      evidence_count: 9,
    };
    const read = (interval_proposal: unknown) => {
      const [version] =
        readPmVersions({ versions: [{ ...entry(4), interval_proposal }] }) ??
        [];
      assert.ok(version);
      return version;
    };
    assert.deepEqual(read(approved).interval_proposal, approved);
    const note = (name: string) =>
      intervalVersionNote(approved, null, name, approved.evidence_count);
    assert.equal(pmVersionIntervalNote(read(approved)), note("Alex Rivera"));
    assert.equal(
      pmVersionIntervalNote(read({ ...approved, approved_by_name: null })),
      note("Morgan Bell"),
    );
    for (const unreadable of [
      undefined,
      null,
      "60",
      { ...approved, to_interval_days: null },
      { ...approved, from_interval_days: null, to_interval_days: null },
      { ...approved, meter: { name: "Run hours" } },
      { ...approved, evidence_count: null },
    ]) {
      const version = read(unreadable);
      assert.equal(version.number, 4);
      assert.equal(version.interval_proposal, null);
      assert.equal(pmVersionIntervalNote(version), null);
    }
  });

  it("reads a version's snapshot with its issued instructions", () => {
    const version = readPmVersion({
      ...entry(2),
      snapshot: {
        asset_id: PUMP,
        title: "Inspect air intake and filters",
        work_type: "preventive",
        sub_type_id: null,
        mode: "fixed",
        interval_days: 30,
        start_on: "2026-11-14",
        lead_days: 7,
        estimated_hours: 1.5,
        default_crew_id: null,
        urgency: "normal",
        tolerance_share: null,
        checklist: [step("Check intake grille", "Intake")],
        parts: [{ name: "Intake filter", quantity: 1 }],
        instructions: [
          {
            document_id: "88888888-8888-4888-8888-888888888888",
            title: "Compressor intake isolation",
            safety: true,
            version_id: "99999999-9999-4999-8999-999999999999",
            number: 2,
            file_name: "isolation.pdf",
            mime_type: "application/pdf",
            byte_size: 2048,
            approved_at: "2026-11-21T14:16:00Z",
            approved_by_name: "Alex Rivera",
          },
        ],
      },
    });
    assert.equal(version?.number, 2);
    assert.equal(version?.snapshot.checklist.length, 1);
    assert.equal(version?.snapshot.instructions[0]?.number, 2);
    assert.equal(version?.snapshot.parts[0]?.name, "Intake filter");
    assert.equal(readPmVersion({ ...entry(2), snapshot: {} }), null);
  });

  it("reads a route's version with its location and checkpoints (#522)", () => {
    const location_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const stop = {
      asset_id: PUMP,
      checklist: [step("Check intake grille", "Intake")],
      readings: [],
    };
    const version = readPmVersion({
      ...entry(2),
      snapshot: {
        title: "Line 3 weekly walk",
        mode: "fixed",
        interval_days: 7,
        start_on: "2026-12-07",
        lead_days: 2,
        urgency: "normal",
        location_id,
        checkpoints: [stop],
      },
    });
    assert.equal(version?.snapshot.location_id, location_id);
    assert.equal(version?.snapshot.checkpoints?.[0]?.asset_id, PUMP);
    assert.equal(version?.snapshot.checkpoints?.[0]?.checklist.length, 1);
  });

  describe("a version saved with a meter trigger (#519)", () => {
    const base = {
      title: "Change compressor oil",
      mode: "fixed",
      urgency: "normal",
      checklist: [],
      parts: [],
      instructions: [],
    };
    const noTime = { interval_days: null, start_on: null, lead_days: null };
    const time = { interval_days: 90, start_on: "2026-11-14", lead_days: 7 };
    const meter = {
      meter_id: "77777777-7777-4777-8777-777777777777",
      meter_interval: 500,
      start_reading: 12000,
      meter_lead_percent: 20,
    };
    const read = (snapshot: object) =>
      readPmVersion({ ...entry(2), snapshot: { ...base, ...snapshot } })
        ?.snapshot;

    it("reads a meter-only version, with no time settings", () => {
      const got = read({ ...noTime, ...meter });
      assert.ok(got);
      assert.partialDeepStrictEqual(got, { ...noTime, ...meter });
    });

    it("keeps the meter settings of a combined version", () => {
      const got = read({ ...time, ...meter });
      assert.ok(got);
      assert.partialDeepStrictEqual(got, { ...time, ...meter });
    });

    it("reads a time version as having no meter", () => {
      assert.equal(read(time)?.meter_id, null);
      assert.equal(read(time)?.meter_interval, null);
    });

    it("refuses a version with no whole trigger", () => {
      assert.equal(read(noTime), undefined);
      assert.equal(read({ ...time, lead_days: null, ...meter }), undefined);
      assert.equal(read({ ...time, ...meter, start_reading: null }), undefined);
    });
  });
});

describe("after Save PM", () => {
  const open = (over: Record<string, unknown> = {}): PmOpenOrder => {
    const read = readPmOpenOrder({
      id: ORDER,
      code: "WO-1182",
      status: "scheduled",
      pm_cycle_index: 3,
      pm_due_on: "2026-12-14",
      pm_version: 2,
      pm_tolerance_days: 3,
      started: false,
      ...over,
    });
    assert.ok(read);
    return read;
  };
  const planner = { apply: true };

  it("does nothing with no order, or one on the saved version", () => {
    assert.deepEqual(
      pmAfterSave({ version: { number: 3 }, open: null }, planner),
      { kind: "none" },
    );
    assert.deepEqual(
      pmAfterSave({ version: { number: 2 }, open: open() }, planner),
      { kind: "none" },
    );
  });

  it("asks a Planner about a never-started order", () => {
    const outcome = pmAfterSave(
      { version: { number: 3 }, open: open() },
      planner,
    );
    assert.equal(outcome.kind, "ask");
    assert.ok(outcome.kind === "ask");
    assert.equal(outcome.from, 2);
    assert.equal(outcome.to, 3);
    assert.deepEqual(pmApplyBody(outcome), {
      pm_version: 3,
      work_order_id: ORDER,
    });
  });

  it("keeps a started order's version, even back in Scheduled", () => {
    const outcome = pmAfterSave(
      { version: { number: 3 }, open: open({ started: true }) },
      planner,
    );
    assert.equal(outcome.kind, "started");
    assert.ok(outcome.kind === "started");
    assert.equal(outcome.keeps, 2);
    assert.equal(outcome.order.status, "scheduled");
  });

  it("tells someone who may not update orders that it keeps its version", () => {
    assert.equal(
      pmAfterSave({ version: { number: 3 }, open: open() }, { apply: false })
        .kind,
      "not_allowed",
    );
  });

  it("names why an update was refused", () => {
    assert.equal(pmApplyRefusal("work_order_started"), "started");
    assert.equal(pmApplyRefusal("checklist_frozen"), "started");
    assert.equal(pmApplyRefusal("pm_work_order_changed"), "order_changed");
    assert.equal(pmApplyRefusal("no_open_work_order"), "order_changed");
    assert.equal(pmApplyRefusal("pm_version_changed"), "pm_changed");
    assert.equal(pmApplyRefusal("role_refused"), "not_allowed");
    assert.equal(pmApplyRefusal("bad_request"), null);
  });
});

it("round-trips linked parts through the PM editor and preserves free-text lines", () => {
  const legacy = { name: "Legacy gasket", quantity: 2 };
  const linked = {
    part_id: PUMP,
    part_code: "PRT-0012",
    name: "Filter pad",
    stock_unit: "box",
    quantity: 0.125,
  };
  const saved = readPmPlannedParts([legacy, linked]);
  assert.deepEqual(saved, [legacy, linked]);
  assert.deepEqual(
    pmContentsOf({ checklist: [], parts: pmPartDraftsOf(saved) }),
    {
      checklist: [],
      parts: [legacy, { part_id: PUMP, quantity: linked.quantity }],
    },
  );
});
