import assert from "node:assert/strict";
import { it } from "node:test";
import {
  companyMapping,
  type ImportKind,
  type ImportMapping,
  type ImportReason,
  importDependencies,
  importFields,
  joinChoices,
  parseImportPreview,
  readImportMapping,
  takesMatches,
} from "@hum/session";

// #1484: what an import is told about meters and PMs.

const counts = { new: 0, no_change: 0, skipped: 0, left_out: 0, error: 1 };
const preview = (reason: unknown) =>
  parseImportPreview({
    outcomes: [
      {
        kind: "pm",
        rows: [2],
        source_id: "P1",
        name: "Grease",
        result: "error",
        reason,
        parent: null,
        location: null,
      },
    ],
    counts,
    digest: "d",
    meters: { no_kind: 2 },
  });

it("a PM waits for its asset and meter, and a meter for its asset", () => {
  assert.deepEqual(importDependencies.meter, ["asset"]);
  assert.deepEqual(importDependencies.pm, ["asset", "meter"]);
});

it("no value of a safety column can be matched, and every other PM and meter column can", () => {
  const safety = ["steps", "checklist", "procedure"];
  for (const kind of ["meter", "pm"] satisfies ImportKind[])
    for (const field of importFields[kind]) {
      const takes = !safety.includes(field);
      assert.equal(takesMatches(kind, field), takes, field);
      if (takes) continue;
      const mapping = {
        kind,
        columns: ["title", field],
        identify: null,
        rules: [{ column: 1, matches: [{ from: "Stop", to: "Go" }] }],
      };
      assert.equal(readImportMapping(mapping, 2), null, field);
      assert.ok(readImportMapping({ ...mapping, rules: undefined }, 2));
    }
});

it("takes only Hum's own words for what a meter counts and how a PM repeats", () => {
  const meter = (more: object) =>
    readImportMapping(
      { kind: "meter", columns: ["name", "meter_kind"], identify: 0, ...more },
      2,
    );
  const to = (value: string | null) => ({
    rules: [{ column: 1, matches: [{ from: "Std", to: value }] }],
  });
  assert.ok(meter(to("hours")));
  assert.ok(meter(to(null)));
  assert.equal(meter(to("days")), null);
  assert.equal(meter({ meter_kind: "counter" })?.meter_kind, "counter");
  assert.equal(meter({ meter_kind: null })?.meter_kind, null);
  assert.equal(meter({ meter_kind: "days" }), null);
  assert.equal(
    readImportMapping(
      { kind: "pm", columns: ["title"], identify: 0, meter_kind: "hours" },
      1,
    ),
    null,
  );
  assert.equal(
    readImportMapping({ kind: "pm", columns: ["name"], identify: 0 }, 1),
    null,
    "a PM needs its title",
  );
});

it("a set saved for the company keeps no match that names one site's asset or meter", () => {
  const mode = { column: 3, matches: [{ from: "Fixed date", to: "fixed" }] };
  const first = { column: 4, order: "day" as const };
  const mapping: ImportMapping = {
    kind: "pm",
    columns: ["title", "asset", "meter", "mode", "first_due"],
    identify: null,
    rules: [
      { column: 1, matches: [{ from: "K1", to: "Kiln" }] },
      { column: 2, matches: [{ from: "B", to: "Burner" }] },
      mode,
      first,
    ],
  };
  assert.deepEqual(companyMapping(mapping), {
    ...mapping,
    rules: [mode, first],
  });
});

it("joins two files' answers unless they say their meters count differently", () => {
  const join = (a?: "hours" | null, b?: "hours" | "counter") => {
    const [one, two] = [a, b].map((meter_kind) => ({
      headers: ["Name"],
      mappings: [
        {
          kind: "meter" as const,
          columns: ["name" as const],
          identify: null,
          ...(meter_kind !== undefined && { meter_kind }),
        },
      ],
    }));
    return one && two && joinChoices(one, two)?.mappings[0]?.meter_kind;
  };
  assert.equal(join(undefined, "hours"), "hours");
  assert.equal(join("hours", "counter"), undefined);
  assert.equal(join(null, "counter"), undefined);
});

it("reads every reason a meter or PM can give, with the cell exactly as the file has it", () => {
  const cell = " \t\r\n\u200b";
  const reasons: ImportReason[] = [
    { code: "invalid", field: "steps", value: cell },
    { code: "conflict", field: "last_done_reading", value: "41" },
    { code: "blank", field: "asset" },
    { code: "unknown", field: "meter", value: "Dial" },
    { code: "asset_retired", value: "Kiln" },
    {
      code: "link_error",
      field: "asset",
      parent: { by: "source", value: "A9" },
      left_out: "Ghost",
    },
    {
      code: "invalid_pm",
      problems: { title: "too_long" },
      meter_problems: { meter_interval: "interval_not_positive" },
    },
    {
      code: "differs",
      differences: [{ field: "steps", hum: null, file: null, text: true }],
    },
  ];
  for (const reason of reasons)
    assert.deepEqual(preview(reason).outcomes[0]?.reason, reason);
  assert.deepEqual(preview(null).meters, { no_kind: 2 });
  for (const bad of [
    { code: "invalid", field: "colour", value: "x" },
    { code: "invalid_pm", problems: { title: "odd" }, meter_problems: {} },
    { code: "invalid_pm", problems: { colour: "blank" }, meter_problems: {} },
    { code: "link_error", field: "steps", parent: { by: "row", value: 2 } },
  ])
    assert.throws(() => preview(bad), JSON.stringify(bad));
});
