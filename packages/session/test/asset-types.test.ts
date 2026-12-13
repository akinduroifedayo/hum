import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  type AssetType,
  type AssetTypeField,
  assetFieldsOf,
  assetTypeDrawingIds,
  assetValueProblem,
  carriesFrequentCheck,
  criticalityLevel,
  criticalitySetBy,
  defaultPmInputProblems,
  defaultPmProblemMessage,
  fieldInputProblem,
  fieldKindLabels,
  fieldKinds,
  formatAssetValue,
  isAssetDate,
  normaliseDefaultPmInput,
  normaliseFieldInput,
  parseAssetTypeDetail,
  parseAssetTypesView,
  pickableAssetTypes,
} from "../src/asset-types.ts";
import { SessionViewError } from "../src/parse.ts";

const choice: AssetTypeField = {
  id: "f-finish",
  name: "Finish",
  kind: "choice",
  required: false,
  options: [
    { id: "o-gloss", label: "Gloss", removed: false },
    { id: "o-matt", label: "Matt", removed: true },
  ],
  usedOn: 2,
  samples: [{ code: "AST-0001", value: "Matt" }],
};

const type: AssetType = {
  id: "t-1",
  version: 3,
  name: "Sorter",
  starter: false,
  drawing: null,
  archivedAt: null,
  updatedAt: "2026-12-03T10:00:00.000Z",
  siteCount: 1,
  totalCount: 2,
  fields: [choice],
  removedFields: [
    {
      id: "f-speed",
      name: "Belt speed",
      kind: "number",
      required: false,
      unit: "m/s",
      usedOn: 2,
      samples: [],
      removedAt: "2026-12-02T09:00:00.000Z",
      removedBy: "Mia Manager",
    },
  ],
  defaults: { safety: 3, production: 4, quality: 2, repairCost: 3 },
  defaultPms: [
    {
      id: "d-1",
      title: "Sorter inspection",
      interval_days: 30,
      lead_days: 3,
      steps: ["Check the belt"],
    },
  ],
  frequentCheck: false,
};

test("the five field kinds and their labels", () => {
  assert.deepEqual(fieldKinds, ["text", "number", "date", "choice", "boolean"]);
  assert.equal(fieldKindLabels.boolean, "Yes / No");
});

test("the highest single answer sets the level, never a sum", () => {
  const answers = { safety: 2, production: 2, quality: 2, repairCost: 2 };
  assert.equal(criticalityLevel(answers), "D");
  assert.equal(criticalityLevel({ ...answers, quality: 3 }), "C");
  assert.equal(criticalityLevel({ ...answers, production: 4 }), "B");
  assert.equal(criticalityLevel({ ...answers, repairCost: 5 }), "A");
  assert.equal(criticalitySetBy({ ...answers, production: 4 }), "production");
  assert.equal(criticalityLevel(null), null);
  assert.equal(criticalityLevel({ ...answers, safety: 6 }), null);
});

test("criticality levels follow the starter asset type spec", () => {
  const spec = readFileSync(
    new URL("../../../specs/starter-asset-types.md", import.meta.url),
    "utf8",
  );
  const rule = spec
    .split("\n")
    .find((line) => line.startsWith("- **Default criticality answers**"));
  assert.ok(rule, "Starter asset types must specify default criticality");
  const levels = new Map<number, string>();
  for (const [, first, last, level] of rule.matchAll(
    /`(\d)(?:–(\d))? = ([A-D])`/g,
  )) {
    assert.ok(first && level);
    for (let score = Number(first); score <= Number(last ?? first); score++) {
      levels.set(score, level);
    }
  }
  const scores = [1, 2, 3, 4, 5];
  assert.deepEqual(
    [...levels.keys()].sort(),
    scores,
    "The spec must cover each score",
  );
  for (const score of scores) {
    const answers = {
      safety: score,
      production: score,
      quality: score,
      repairCost: score,
    };
    assert.equal(
      criticalityLevel(answers),
      levels.get(score),
      `Score ${score}`,
    );
  }
});

test("drawing ids are the 34 starter rows", () => {
  assert.equal(assetTypeDrawingIds.length, 34);
  assert.equal(assetTypeDrawingIds[0], "01");
  assert.equal(assetTypeDrawingIds[33], "34");
});

test("a field input is checked against the type's other fields and its own use", () => {
  const others = [{ id: "f-1", name: "Belt width" }];
  const text = { name: "Fluid", kind: "text", required: false } as const;
  assert.equal(fieldInputProblem(text, others), null);
  assert.deepEqual(
    fieldInputProblem({ ...text, name: " belt WIDTH " }, others),
    {
      field: "field.name",
      problem: "field_taken",
    },
  );
  assert.deepEqual(
    fieldInputProblem({ ...text, name: "serial number" }, others),
    {
      field: "field.name",
      problem: "standard_field",
    },
  );
  // The field itself keeps its own name, and its kind until it is used.
  const current = { id: "f-1", kind: "number" as const, usedOn: 0 };
  assert.equal(
    fieldInputProblem({ ...text, name: "Belt width" }, others, current),
    null,
  );
  assert.deepEqual(
    fieldInputProblem({ ...text, name: "Belt width" }, others, {
      ...current,
      usedOn: 1,
    }),
    { field: "field.kind", problem: "kind_locked" },
  );
  const options = (labels: string[]) => ({
    name: "Mode",
    kind: "choice" as const,
    required: false,
    options: labels.map((label) => ({ label })),
  });
  assert.deepEqual(fieldInputProblem(options(["Only"]), []), {
    field: "field.options",
    problem: "too_few_options",
  });
  assert.deepEqual(fieldInputProblem(options(["A", " "]), []), {
    field: "field.options",
    problem: "option_blank",
  });
  // A removed option can't be sent back as kept.
  assert.deepEqual(
    fieldInputProblem(
      {
        ...options(["Gloss"]),
        options: [
          { id: "o-gloss", label: "Gloss" },
          { id: "o-matt", label: "Matt" },
        ],
      },
      [],
      choice,
    ),
    { field: "field.options", problem: "option_unknown" },
  );
});

test("normalising keeps a unit only on Number and options only on Choice", () => {
  assert.deepEqual(
    normaliseFieldInput({
      name: " Size ",
      kind: "text",
      required: false,
      unit: "mm",
      options: [{ label: "x" }],
    }),
    { name: "Size", kind: "text", required: false },
  );
  assert.deepEqual(
    normaliseFieldInput({
      name: "Size",
      kind: "number",
      required: true,
      unit: " mm ",
    }),
    { name: "Size", kind: "number", required: true, unit: "mm" },
  );
});

test("a new value fits its field's kind; a removed option is not offered", () => {
  const field = (kind: AssetTypeField["kind"], required = false) => ({
    kind,
    required,
  });
  assert.equal(assetValueProblem(field("text", true), undefined), "required");
  assert.equal(assetValueProblem(field("text"), undefined), null);
  assert.equal(assetValueProblem(field("number"), 0), null);
  assert.equal(assetValueProblem(field("number"), "4"), "wrong_kind");
  assert.equal(assetValueProblem(field("boolean"), false), null);
  assert.equal(assetValueProblem(field("date"), "2026-02-30"), "bad_date");
  assert.equal(assetValueProblem(field("date"), "0096-02-29"), null);
  assert.equal(assetValueProblem(field("date"), "0000-02-29"), "bad_date");
  assert.equal(assetValueProblem(choice, "o-gloss"), null);
  assert.equal(assetValueProblem(choice, "o-matt"), "not_offered");
  assert.ok(isAssetDate("2028-02-29"));
  assert.ok(!isAssetDate("2027-02-29"));
});

test("an asset shows its live fields to fill in and its removed values read-only", () => {
  const shown = assetFieldsOf(type, { "f-finish": "o-matt", "f-speed": 1.8 });
  assert.deepEqual(
    shown.live.map(({ field, value }) => [field.name, value]),
    [["Finish", "o-matt"]],
  );
  assert.deepEqual(
    shown.removed.map(({ field, text }) => [field.name, text]),
    [["Belt speed", "1.8 m/s"]],
  );
  assert.equal(formatAssetValue(choice, "o-matt"), "Matt");
  assert.equal(formatAssetValue({ kind: "boolean" }, false), "No");
  assert.deepEqual(assetFieldsOf(type, {}).removed, []);
});

test("pickers leave archived types out", () => {
  const archived = {
    ...type,
    id: "t-2",
    archivedAt: "2026-12-03T11:00:00.000Z",
  };
  assert.deepEqual(
    pickableAssetTypes([type, archived]).map((t) => t.id),
    ["t-1"],
  );
});

test("the API's answers parse, and a malformed one throws", () => {
  const json = JSON.parse(JSON.stringify({ types: [type], mayEdit: true }));
  assert.deepEqual(parseAssetTypesView(json), { types: [type], mayEdit: true });
  const detail = {
    type,
    activity: [
      {
        id: "9",
        at: "2026-12-03T10:00:00.000Z",
        actor: "Mia Manager",
        action: "remove-field",
        before: null,
        after: null,
      },
    ],
    mayEdit: false,
    defaultPmsChanged: { at: "2026-12-02T14:08:00.000Z", by: "Mia Manager" },
  };
  assert.deepEqual(
    parseAssetTypeDetail(JSON.parse(JSON.stringify(detail))),
    detail,
  );
  assert.throws(
    () =>
      parseAssetTypesView({
        types: [{ ...type, drawing: "35" }],
        mayEdit: true,
      }),
    SessionViewError,
  );
  assert.throws(
    () =>
      parseAssetTypesView({
        types: [{ ...type, defaults: { safety: 1 } }],
        mayEdit: true,
      }),
    SessionViewError,
  );
});

test("a body from before default PMs parses with an empty list", () => {
  const older = Object.fromEntries(
    Object.entries(type).filter(
      ([key]) => key !== "defaultPms" && key !== "frequentCheck",
    ),
  );
  const parsed = parseAssetTypeDetail({
    type: older,
    activity: [],
    mayEdit: true,
  });
  assert.deepEqual(parsed.type.defaultPms, []);
  assert.equal(parsed.type.frequentCheck, false);
  assert.equal(parsed.defaultPmsChanged, null);
  assert.throws(
    () =>
      parseAssetTypesView({
        types: [{ ...type, defaultPms: [{ id: "d-2", title: "No steps" }] }],
        mayEdit: true,
      }),
    SessionViewError,
  );
});

test("a default PM is trimmed and checked in form order", () => {
  const input = normaliseDefaultPmInput({
    title: "  Monthly check ",
    interval_days: 30,
    lead_days: 3,
    steps: [" Check guards ", "   ", "Check belt"],
  });
  assert.deepEqual(input, {
    title: "Monthly check",
    interval_days: 30,
    lead_days: 3,
    steps: ["Check guards", "Check belt"],
  });
  const others = [{ id: "d-1", title: "MONTHLY CHECK" }];
  assert.deepEqual(defaultPmInputProblems(input, others, "d-1"), []);
  assert.deepEqual(
    defaultPmInputProblems(input, others).map((p) => p.problem),
    ["pm_title_taken"],
  );
  assert.deepEqual(
    defaultPmInputProblems(
      { title: " ", interval_days: 30, lead_days: 30, steps: [] },
      [],
    ),
    [
      { field: "pm.title", problem: "pm_title_blank" },
      { field: "pm.lead_days", problem: "lead_not_shorter" },
    ],
  );
  assert.deepEqual(
    defaultPmInputProblems(
      { title: "A", interval_days: 0, lead_days: 1.5, steps: [] },
      [],
    ).map((p) => p.problem),
    ["interval_not_whole", "lead_not_whole"],
  );
  assert.deepEqual(
    defaultPmInputProblems(
      {
        title: "A",
        interval_days: 36_501,
        lead_days: 0,
        steps: ["x".repeat(201)],
      },
      [],
    ).map((p) => p.problem),
    ["interval_too_long", "step_too_long"],
  );
});

test("default PM problems use DESIGN.md's words", () => {
  const at = { typeName: "Conveyor", intervalDays: 30 };
  assert.equal(
    defaultPmProblemMessage("pm_title_blank", at),
    "Enter a PM title",
  );
  assert.equal(
    defaultPmProblemMessage("pm_title_taken", at),
    "Conveyor already has a default PM with this title",
  );
  assert.equal(
    defaultPmProblemMessage("lead_not_shorter", at),
    "Must be fewer days than the repeat. This PM repeats every 30 days.",
  );
  assert.equal(
    defaultPmProblemMessage("interval_not_whole", at),
    "Enter a whole number of days, 1 or more.",
  );
  assert.equal(
    defaultPmProblemMessage("lead_not_whole", at),
    "Enter a whole number of days, 0 or more.",
  );
});

test("five starter types carry the frequent-check note", () => {
  const keys = assetTypeDrawingIds.filter(carriesFrequentCheck);
  assert.deepEqual(keys, ["05", "10", "27", "29", "30"]);
  assert.equal(carriesFrequentCheck(null), false);
});
