import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ImportField, ImportMapping, ImportTable } from "@hum/session";
import type { ImportConvertedSheet } from "../src/import-ai-convert.ts";
import type { ImportPmDraft } from "../src/import-ai-pms.ts";
import type {
  ImportDecision,
  ImportQuestion,
  ImportVerdict,
} from "../src/import-ai-proposals.ts";
import type {
  ImportReview,
  ImportReviewSheet,
} from "../src/import-ai-review.ts";
import { planImport, planImportSet } from "../src/import-plan.ts";
import {
  asked,
  converted,
  decide,
  mappingOf,
  open,
  question,
  read,
  table,
} from "./import-ai-review-harness.ts";

const SITE = {
  locations: ["Coil Bay", "Resin Annex"].map((name, at) => ({
    id: `l${at}`,
    code: `LOC-${at}`,
    name,
    parent_id: null,
    source_ids: [],
  })),
  assets: [],
};
const PLACES = SITE.locations.map(({ name }) => name);

const HEADS = ["ID", "Name", "Site Location", "Start Date"];
const MAPPING: ImportMapping = {
  kind: "asset",
  columns: [null, "name", "location", "installed_on"],
  identify: 0,
};
const places = {
  column: 2,
  field: "asset.location",
  options: PLACES,
};
const L = "f1s1c3:asset.location";
const DATES = "f1s1c4:dates";
const to = (name: string) => ({ edit: `asset.location:${name}` });

const assets = (file: ImportTable, more: Partial<ImportReviewSheet> = {}) =>
  open([{ sources: [file] }], {
    id: "f1s1",
    mapping: MAPPING,
    values: [places],
    ...more,
  });

/** What the importer itself makes of the mapping: each record's rows, result and reason. */
const planned = (file: ImportTable, mapping: ImportMapping) =>
  planImport(file, mapping, SITE).outcomes.map(
    ({ rows, result, reason, location }) => ({
      rows,
      result,
      reason: reason?.code ?? null,
      location,
    }),
  );

const installed = (file: ImportTable, mapping: ImportMapping) =>
  planImport(file, mapping, SITE).records.map((r) => r.installed_on);

const refusals = (review: ImportReview, decisions: ImportDecision[]) => {
  const result = review.convert(decisions);
  assert.ok(result.outcome === "refused", JSON.stringify(result));
  return result.refusals.map(({ target, why }) => [target, why]);
};

describe("a person's import decisions become a mapping the importer runs (#1495)", () => {
  it("places, leaves out and refuses values as decided, over every row", () => {
    const file = table(
      HEADS,
      ...Array.from({ length: 30 }, (_, at) => [
        `A${at}`,
        `Fan ${at}`,
        "bay 2",
        "",
      ]),
      ["B1", "Vent", "BAY 2", ""],
      ["B2", "Belt", "bay  2", ""],
      ["B3", "Drum", "scrap", ""],
      ["B4", "Hopper", "mystery", ""],
      ["B5", "Hopper B", "annex", ""],
      ["B5", "Hopper B", "annex", ""],
    );
    const review = assets(file);
    assert.deepEqual(
      review.questions
        .filter(({ job }) => job === "values")
        .map(({ about, rows }) => [about, rows.length]),
      [
        ["bay 2", 30],
        ["BAY 2", 1],
        ["bay  2", 1],
        ["scrap", 1],
        ["mystery", 1],
        ["annex", 2],
      ],
    );
    const decisions = [
      decide(review, `${L}:1`, to("Coil Bay")),
      decide(review, `${L}:2`, to("Coil Bay")),
      decide(review, `${L}:4`, "leave_out"),
      decide(review, `${L}:6`, to("Resin Annex")),
    ];
    const result = review.convert([...decisions, ...decisions]);
    const mapping = mappingOf(result);
    assert.deepEqual(mapping.rules, [
      {
        column: 2,
        matches: [
          { from: "bay 2", to: "Coil Bay" },
          { from: "BAY 2", to: "Coil Bay" },
          { from: "scrap", to: null },
          { from: "annex", to: "Resin Annex" },
        ],
      },
    ]);
    assert.equal(converted(result).audit.length, 4, "a repeat counts once");
    assert.deepEqual(
      converted(result)
        .sheets[0]?.undecided.filter(({ target }) => target.startsWith(L))
        .map(({ about, row_count }) => [about, row_count]),
      [
        ["bay  2", 1],
        ["mystery", 1],
      ],
    );
    const plan = planImport(file, mapping, SITE);
    assert.deepEqual(plan.outcomes.length, 35);
    assert.deepEqual(planned(file, mapping).slice(29), [
      { rows: [31], result: "new", reason: null, location: "Coil Bay" },
      { rows: [32], result: "new", reason: null, location: "Coil Bay" },
      { rows: [33], result: "error", reason: "unplaced", location: null },
      { rows: [34], result: "left_out", reason: "left_out", location: null },
      { rows: [35], result: "error", reason: "unplaced", location: null },
      {
        rows: [36, 37],
        result: "new",
        reason: null,
        location: "Resin Annex",
      },
    ]);
    assert.equal(plan.records.length, 32);
  });

  const dated = table(
    HEADS,
    ["A1", "Fan", "Coil Bay", "04/05/2026"],
    ["A2", "Vent", "Coil Bay", "30/09/2026"],
  );
  const dates = () => assets(dated, { values: [] });

  it("reads an unclear date the way a person accepted or edited, and errors it when rejected", () => {
    const after = (verdict: ImportVerdict) => {
      const review = dates();
      const decision = decide(review, DATES, verdict, "dates:day");
      assert.equal(decision.row_count, 1);
      const mapping = mappingOf(review.convert([decision]));
      return {
        outcome: decision.outcome,
        rules: mapping.rules,
        installed: installed(dated, mapping),
        reasons: planned(dated, mapping).map(({ reason }) => reason),
      };
    };
    assert.deepEqual(after("accept"), {
      outcome: "accepted",
      rules: [{ column: 3, order: "day" }],
      installed: ["2026-05-04", "2026-09-30"],
      reasons: [null, null],
    });
    assert.deepEqual(after({ edit: "dates:month" }), {
      outcome: "edited",
      rules: [{ column: 3, order: "month" }],
      installed: ["2026-04-05", "2026-09-30"],
      reasons: [null, null],
    });
    assert.deepEqual(after("reject"), {
      outcome: "rejected",
      rules: undefined,
      installed: ["2026-09-30"],
      reasons: ["bad_date", null],
    });
  });

  it("gives a date order to both the asset and its PM on one sheet", () => {
    const heads = [...HEADS, "Recurrence Type", "Next Due Date"];
    const both = table(heads, [
      "A1",
      "Fan",
      "Coil Bay",
      "04/05/2026",
      "weekly",
      "2026-10-01",
    ]);
    const mapping: ImportMapping = {
      ...MAPPING,
      columns: [...MAPPING.columns, null, null],
    };
    for (const [first_due, due] of [
      [undefined, undefined],
      [3, "2026-05-04"],
      [5, "2026-10-01"],
    ] as const) {
      const review = assets(both, {
        mapping,
        values: [],
        pm: { interval_days: 4, ...(first_due && { first_due }) },
      });
      const result = review.convert([
        decide(review, DATES, { edit: "dates:day" }),
        decide(review, "f1s1c5:pm.interval:1", { edit: "pm.interval:7 days" }),
      ]);
      const ready = mappingOf(result);
      assert.deepEqual(ready.rules, [{ column: 3, order: "day" }]);
      assert.deepEqual(installed(both, ready), ["2026-05-04"]);
      const draft = converted(result).sheets[0]?.pms[0];
      assert.ok(draft?.state === "ready");
      assert.equal(draft.values.first_due, due);
    }
  });

  it("makes the same mapping by hand with AI off as by accepting the proposal", () => {
    const review = dates();
    const accepted = decide(review, DATES, "accept", "dates:day");
    const byHand = decide(review, DATES, { edit: "dates:day" });
    assert.deepEqual(
      [accepted.manual, accepted.outcome, byHand.manual, byHand.outcome],
      [false, "accepted", true, "edited"],
    );
    assert.deepEqual([byHand.proposed, byHand.reason], [null, null]);
    assert.deepEqual(
      mappingOf(review.convert([accepted])),
      mappingOf(review.convert([byHand])),
    );
  });

  it("keeps one value's two sheets apart through the importer's own set", () => {
    const sheet = (id: string) =>
      table(["ID", "Name", "Site Location"], [id, `Fan ${id}`, "main"]);
    const [one, two] = [sheet("A1"), sheet("A2")];
    const mapping: ImportMapping = {
      kind: "asset",
      columns: [null, "name", "location"],
      identify: 0,
    };
    const review = open(
      [{ sources: [one, two] }],
      { id: "f1s1", mapping, values: [places] },
      { id: "f1s2", mapping, values: [places] },
    );
    const result = review.convert([
      decide(review, `${L}:1`, to("Coil Bay")),
      decide(review, "f1s2c3:asset.location:1", to("Resin Annex")),
    ]);
    const plan = planImportSet(
      [
        { name: "one", table: one, mapping: mappingOf(result, 0) },
        { name: "two", table: two, mapping: mappingOf(result, 1) },
      ],
      SITE,
    );
    assert.deepEqual(
      plan.outcomes.map(({ result, location }) => [result, location]),
      [
        ["new", "Coil Bay"],
        ["new", "Resin Annex"],
      ],
    );
  });

  it("converts the files it was opened with, whatever happens to the caller's", () => {
    const file = table(["Name"], ["Coil pump"], ["Fan"]);
    const review = open([{ sources: [file] }], {
      id: "f1s1",
      mapping: { kind: "asset", columns: ["name"], identify: null },
      types: { names: ["Pump"] },
    });
    file.rows.pop();
    assert.deepEqual(converted(review.convert([])).sheets[0]?.untyped, [2, 3]);
  });

  it("refuses a rule the importer's own reader won't take", () => {
    const review = assets(table(HEADS, ["A1", "Fan", "bay", ""]), {
      values: [{ ...places, options: ["Coil\0Bay"] }],
    });
    const decision = decide(review, `${L}:1`, to("Coil\0Bay"));
    assert.deepEqual(refusals(review, [decision]), [
      [`${L}:1`, "does_not_fit"],
    ]);
  });

  it("errors every value of a reviewed column nobody decided, rather than import it raw", () => {
    const file = table(HEADS, ["A1", "Fan", "Coil Bay", ""]);
    const mapping = mappingOf(assets(file).convert([]));
    assert.deepEqual(mapping.rules, [{ column: 2, matches: [] }]);
    assert.equal(planned(file, mapping)[0]?.reason, "unplaced");
  });

  it("refuses a whole set of decisions made on other files, mappings or options", () => {
    const rows = [
      ["A1", "Fan", "bay", ""],
      ["A2", "Vent", "annex", ""],
    ];
    const file = table(HEADS, ...rows);
    const review = assets(file);
    const [first, second] = [
      decide(review, `${L}:1`, to("Coil Bay")),
      decide(review, `${L}:2`, to("Resin Annex")),
    ];
    const moved: ImportMapping = { ...MAPPING, identify: null };
    const both = [
      [`${L}:1`, "stale"],
      [`${L}:2`, "stale"],
    ];
    const changed: Record<string, ImportReview> = {
      row: assets(table(HEADS, ...rows, ["A3", "Belt", "bay", ""])),
      cell: assets(
        table(HEADS, ["A1", "Fan 2", "bay", ""], ["A2", "Vent", "annex", ""]),
      ),
      headerRow: assets({ ...file, header_row: 2 }),
      mapping: assets(file, { mapping: moved }),
      options: assets(file, {
        values: [{ ...places, options: [...PLACES, "Dock"] }],
      }),
    };
    for (const [what, other] of Object.entries(changed)) {
      assert.deepEqual(refusals(other, [first, second]), both, what);
      assert.deepEqual(
        other.decide(question(review, `${L}:1`), null, to("Coil Bay")),
        { refused: "stale" },
        what,
      );
      assert.deepEqual(
        refusals(other, [first, decide(other, `${L}:2`, to("Coil Bay"))]),
        both.slice(0, 1),
        `${what}: one stale decision stops the rest`,
      );
    }
    const proposal = asked(
      read(dates()).find(({ target }) => target === DATES),
    );
    const later = assets(table(HEADS, ["A1", "Fan", "bay", "04/05/2026"]));
    assert.deepEqual(later.decide(question(later, DATES), proposal, "reject"), {
      refused: "stale",
    });
  });

  it("refuses two answers for one target, a changed decision and a forged proposal", () => {
    const file = table(HEADS, ["A1", "Fan", "bay", ""]);
    const review = assets(file);
    const target = `${L}:1`;
    const coil = decide(review, target, to("Coil Bay"));
    const annex = decide(review, target, to("Resin Annex"));
    assert.deepEqual(refusals(review, [coil, annex]), [
      [target, "contradicting"],
    ]);
    const altered: ImportDecision[] = [
      { ...coil, rows: [2, 3], row_count: 2 },
      { ...coil, row_count: 9 },
      { ...coil, decided: { option: "asset.location:Dock" } },
      { ...coil, manual: false },
      { ...coil, outcome: "accepted" },
      { ...coil, proposed: "asset.location:Coil Bay", reason: "It fits." },
    ];
    for (const one of altered)
      assert.deepEqual(refusals(review, [one]), [[target, "altered"]]);
    assert.deepEqual(refusals(review, [{ ...coil, target: "f9s9c9:x:1" }]), [
      ["f9s9c9:x:1", "unknown"],
    ]);

    const day = dates();
    const forge = (option: string, reason: string) =>
      day.decide(
        question(day, DATES),
        {
          ...asked(read(day).find(({ target }) => target === DATES)),
          group: "needs_a_look",
          option,
          reason,
        },
        "accept",
      );
    for (const [option, reason] of [
      ["dates:month", "It fits."],
      ["dates:year", "It fits."],
      ["dates:day", "Lock out the fan first."],
      ["dates:day", "x".repeat(501)],
      ["dates:day", " "],
    ] as const)
      assert.deepEqual(forge(option, reason), { refused: "altered" });
    assert.ok(!("refused" in forge("dates:day", "It fits.")));
  });

  it("records each decision for the audit trail with rows recounted from the file", () => {
    const review = open(
      [
        {
          sources: [
            table(["ID", "Status"], ["1", "open"], ["2", "open"], ["3", "x1"]),
          ],
        },
      ],
      {
        id: "f1s1",
        values: [
          {
            column: 1,
            field: "work_order.status",
            options: ["approved", "planned"],
          },
        ],
      },
    );
    const target = "f1s1c2:work_order.status:1";
    const approved = "work_order.status:approved";
    const record = {
      context: question(review, target).context,
      target,
      job: "values",
      sheet: "f1s1",
      about: "open",
      manual: false,
      proposed: approved,
      reason: "It fits.",
      rows: [2, 3],
      row_count: 2,
    };
    const cases: [ImportVerdict, Partial<ImportDecision>][] = [
      ["accept", { outcome: "accepted", decided: { option: approved } }],
      [
        { edit: approved },
        { outcome: "accepted", decided: { option: approved } },
      ],
      [
        { edit: "work_order.status:planned" },
        {
          outcome: "edited",
          decided: { option: "work_order.status:planned" },
        },
      ],
      ["leave_out", { outcome: "edited", decided: { leave_out: true } }],
      ["reject", { outcome: "rejected", decided: null }],
    ];
    for (const [verdict, rest] of cases)
      assert.deepEqual(decide(review, target, verdict, approved), {
        ...record,
        ...rest,
      });
    const real = question(review, target);
    for (const [verdict, refused] of [
      ["accept", "nothing_proposed"],
      ["reject", "nothing_proposed"],
      [{ edit: "work_order.status:closed" }, "not_an_option"],
      [{ convert: { word: "open", days: 3 } }, "nothing_to_convert"],
    ] as const)
      assert.deepEqual(review.decide(real, null, verdict), { refused });
    assert.deepEqual(
      review.decide(
        question(review, "f1s1c2:work_order.status:2"),
        asked(read(review).find((p) => p.target === target)),
        "accept",
      ),
      { refused: "other_question" },
    );

    assert.deepEqual(
      refusals(review, [decide(review, target, "accept", approved)]),
      [[target, "unsupported_by_importer"]],
      "no import field holds a status yet",
    );
    const rejected = converted(
      review.convert([decide(review, target, "reject", approved)]),
    );
    assert.equal(rejected.audit.length, 1);
    const [sheet] = rejected.sheets;
    assert.ok(sheet?.runs === "alone");
    assert.equal(sheet.mapping, null);
  });

  it("splits a cell only once a person confirms the separator, and never makes a rule for it", () => {
    const file = table(
      HEADS,
      ["A1", "Fan", "bay;annex;bay", ""],
      ["A2", "Vent", "annex", ""],
    );
    const split = (separator: ";" | "none" | null) =>
      assets(file, {
        values: [{ ...places, cells: { multiple: true, separator } }],
      });
    const values = (review: ImportReview) =>
      review.questions
        .filter(({ job }) => job === "values")
        .map(({ about, rows }) => [about, rows]);
    const before = split(null);
    assert.deepEqual(values(before), []);
    const semicolon = decide(before, "f1s1c3:list", { edit: "list:;" });
    assert.deepEqual(semicolon.rows, [2]);
    assert.deepEqual(refusals(before, [semicolon]), [
      ["f1s1c3:list", "separator_not_applied"],
    ]);

    const after = split(";");
    assert.deepEqual(values(after), [
      ["bay", [2]],
      ["annex", [2, 3]],
    ]);
    const bay = decide(after, `${L}:1`, to("Coil Bay"));
    assert.deepEqual(refusals(after, [bay]), [
      [`${L}:1`, "separator_unconfirmed"],
    ]);
    assert.deepEqual(refusals(after, [semicolon, bay]), [
      [`${L}:1`, "unsupported_by_importer"],
    ]);

    const whole = split("none");
    const none = decide(whole, "f1s1c3:list", { edit: "list:none" });
    assert.deepEqual(values(whole), [
      ["bay;annex;bay", [2]],
      ["annex", [3]],
    ]);
    const mapping = mappingOf(
      whole.convert([
        none,
        decide(whole, `${L}:1`, to("Coil Bay")),
        decide(whole, `${L}:2`, to("Resin Annex")),
      ]),
    );
    assert.deepEqual(
      planned(file, mapping).map(({ location }) => location),
      PLACES,
    );
  });

  it("assigns types by row, and stops at a tie", () => {
    const file = table(
      ["Name"],
      ["Coil pump"],
      ["Fan"],
      ["Pump motor"],
      ["Bin"],
    );
    const review = open([{ sources: [file] }], {
      id: "f1s1",
      mapping: { kind: "asset", columns: ["name"], identify: null },
      types: { names: ["Pump", "Motor", "Fan or blower"] },
    });
    const pick = (word: string, name: string) =>
      decide(
        review,
        asked(review.questions.find(({ about }) => about === word)).id,
        { edit: `asset.type:${name}` },
      );
    const clear = [pick("pump", "Pump"), pick("fan", "Fan or blower")];
    const sheet = asked(converted(review.convert(clear)).sheets[0]);
    assert.equal(sheet.runs, "with_rows");
    assert.ok(!("mapping" in sheet), "the mapping alone would lose the types");
    assert.deepEqual(sheet.types, [
      { row: 2, type: "Pump" },
      { row: 4, type: "Pump" },
      { row: 3, type: "Fan or blower" },
    ]);
    assert.deepEqual(sheet.untyped, [5]);

    assert.equal(converted(review.convert([])).sheets[0]?.runs, "alone");

    const tie = review.convert([...clear, pick("motor", "Motor")]);
    assert.ok(tie.outcome === "row_errors");
    assert.ok(!("sheets" in tie));
    assert.deepEqual(tie.errors, [
      {
        sheet: "f1s1",
        row: 4,
        why: "type_conflict",
        types: ["Pump", "Motor"],
      },
    ]);
    assert.deepEqual(
      tie.rest[0]?.types.map(({ row }) => row),
      [2, 3],
    );
  });

  it("links parents by name or number, and errors a row with two that fit", () => {
    const file = table(
      ["Asset ID", "Name", "Parent Asset"],
      ["L-1", "Line 1", ""],
      ["L-1-1", "Line 1 pump", ""],
      ["L-1-1", "Line 1 pump", ""],
      ["L-1-1-1", "Line 1 pump motor", ""],
      ["L-10", "Line 10", ""],
      ["C-1", "Coil pump", ""],
      ["C-2", "Coil pump", ""],
      ["C-3", "Coil pump valve", ""],
      ["L-1-2", "Line 1 fan", "Line 10"],
    );
    const review = open([{ sources: [file] }], {
      id: "f1s1",
      mapping: {
        kind: "asset",
        columns: [null, "name", "parent"],
        identify: 0,
      },
    });
    const byNumber = converted(
      review.convert([
        decide(review, "f1s1:parent", { edit: "parent:number" }),
      ]),
    );
    const links = [
      { row: 3, parent: 2 },
      { row: 4, parent: 2 },
      { row: 5, parent: 3 },
    ];
    assert.deepEqual(byNumber.sheets[0]?.parents, links);
    const byName = review.convert([
      decide(review, "f1s1:parent", "accept", "parent:name"),
    ]);
    assert.ok(byName.outcome === "row_errors");
    assert.deepEqual(byName.errors, [
      { sheet: "f1s1", row: 9, why: "unclear_parent", matches: [7, 8] },
    ]);
    assert.deepEqual(byName.rest[0]?.parents, links);
    assert.equal(byName.audit.length, 1);
    assert.doesNotMatch(
      JSON.stringify([byName.errors, byName.rest]),
      /mapping|"columns"/,
      "nothing here can be run, so row 9 can't come in unlinked",
    );
    assert.deepEqual(converted(review.convert([])).sheets[0]?.parents, []);
    assert.doesNotMatch(
      JSON.stringify(review.input(review.questions)?.data),
      /line|coil|L-1/i,
    );
  });
});

describe("PM drafts from an import (#1495, Import rules 5 and 25)", () => {
  const steps = "1. Stop tumbler.\n2. Check  guard.\t";
  const file = table(
    [
      "Name",
      "Asset Name",
      "Recurrence Type",
      "Recurrence Based On",
      "Start Date",
      "Steps",
    ],
    ["Fan review", "Quench fan", "weekly", "schedule", "2026-10-01", steps],
    ["Belt review", "Belt", "monthly", "", "04/05/2026", steps],
    ["Oil review", "Belt", "30", "", "", steps],
  );
  const pm = {
    name: 0,
    asset: 1,
    interval_days: 2,
    mode: 3,
    first_due: 4,
  };
  const review = open([{ sources: [file] }], { id: "f1s1", pm });
  const I = "f1s1c3:pm.interval";
  const drafts = (...decisions: ImportDecision[]) =>
    converted(review.convert(decisions)).sheets[0]?.pms;
  const exact = () => [
    decide(review, `${I}:1`, "accept", "pm.interval:7 days"),
    decide(review, "f1s1c4:pm.mode:1", { edit: "pm.mode:fixed" }),
  ];

  it("proposes only an exact word, and leaves a month or a bare number unresolved", () => {
    assert.deepEqual(review.input(review.questions)?.data.kinds, [
      "pm.interval:7 days",
      "dates:day",
      "dates:month",
    ]);
    // "Recurrence Based On" isn't a heading Hum sends, so its mode is by hand.
    const mode = question(review, "f1s1c4:pm.mode:1");
    assert.deepEqual([mode.kept, mode.options.length], ["heading_masked", 2]);
    for (const at of [2, 3]) {
      const calendar = question(review, `${I}:${at}`);
      assert.deepEqual(
        [calendar.kept, calendar.options, calendar.needs_days],
        ["not_exact", [], true],
      );
    }
    assert.deepEqual(drafts(...exact()), [
      {
        row: 2,
        state: "ready",
        switched_off: true,
        values: {
          kind: "pm",
          name: "Fan review",
          asset: "Quench fan",
          first_due: "2026-10-01",
          interval_days: "7",
          mode: "fixed",
        },
        approximate: null,
      },
      {
        row: 3,
        state: "unresolved",
        switched_off: true,
        fields: ["first_due", "interval_days"],
        decided: [],
      },
      {
        row: 4,
        state: "unresolved",
        switched_off: true,
        fields: ["interval_days"],
        decided: [],
      },
    ]);
  });

  it("takes a day count for a calendar word only when it repeats the word", () => {
    const monthly = question(review, `${I}:2`);
    const day = asked(read(review).find(({ target }) => target === monthly.id));
    for (const [verdict, refused] of [
      ["accept", "nothing_proposed"],
      [{ edit: "pm.interval:30 days" }, "not_an_option"],
      [{ convert: { word: "weekly", days: 30 } }, "nothing_to_convert"],
      [{ convert: { word: "monthly", days: 0 } }, "nothing_to_convert"],
      [{ convert: { word: "monthly", days: 30.5 } }, "nothing_to_convert"],
      ["leave_out", "nothing_to_leave_out"],
    ] as const)
      assert.deepEqual(review.decide(monthly, day, verdict), { refused });
    assert.deepEqual(
      review.decide(question(review, `${I}:1`), null, {
        convert: { word: "weekly", days: 8 },
      }),
      { refused: "nothing_to_convert" },
    );

    const decision = decide(review, monthly.id, {
      convert: { word: "monthly", days: 30 },
    });
    assert.deepEqual(
      [decision.decided, decision.manual, decision.row_count],
      [{ approximate: { word: "monthly", days: 30 } }, true, 1],
    );
    const order = decide(review, "f1s1c5:dates", { edit: "dates:day" });
    assert.deepEqual(drafts(...exact(), decision, order)?.[1], {
      row: 3,
      state: "ready",
      switched_off: true,
      values: {
        kind: "pm",
        name: "Belt review",
        asset: "Belt",
        first_due: "2026-05-04",
        interval_days: "30",
      },
      approximate: { word: "monthly", days: 30 },
    });
  });

  it("multiplies a count by the unit beside it, and guesses at neither", () => {
    const counted = open(
      [
        {
          sources: [
            table(
              ["Name", "Frequency", "Recurrence Type"],
              ["Fan", "2", "Weeks"],
              ["Belt", "10", "daily"],
              ["Oil", "3", "months"],
              ["Seal", "", "weekly"],
              ["Drum", "1.5", "weekly"],
              ["Bin", "2", ""],
            ),
          ],
        },
      ],
      { id: "f1s1", pm: { name: 0, interval_count: 1, interval_days: 2 } },
    );
    const U = "f1s1c3:pm.interval";
    const result = counted.convert([
      decide(counted, `${U}:1`, { edit: "pm.interval:7 days" }),
      decide(counted, `${U}:2`, "accept", "pm.interval:1 day"),
      decide(counted, `${U}:3`, { convert: { word: "months", days: 30 } }),
      decide(counted, `${U}:4`, "accept", "pm.interval:7 days"),
    ]);
    assert.deepEqual(
      converted(result).sheets[0]?.pms.map((draft) =>
        draft.state === "ready" ? draft.values.interval_days : draft.fields,
      ),
      [
        "14",
        "10",
        "90",
        ["interval_days"],
        ["interval_days"],
        ["interval_days"],
      ],
    );
  });

  it("never reads a step, and changes no byte of one", () => {
    const before = JSON.stringify(file);
    const result = review.convert(exact());
    assert.doesNotMatch(
      JSON.stringify([
        result,
        review.questions,
        review.input(review.questions),
      ]),
      /tumbler|guard/i,
    );
    assert.equal(JSON.stringify(file), before);
    assert.equal(file.rows[0]?.cells[5], steps);

    const heads: (ImportField | null)[] = ["name", null];
    const mixed = table(["Name", "Steps"], ["Fan", steps]);
    const sheet = open([{ sources: [mixed] }], {
      id: "f1s1",
      mapping: { kind: "asset", columns: heads, identify: null },
    });
    assert.deepEqual(mappingOf(sheet.convert([])).columns, heads);
    assert.equal(mixed.rows[0]?.cells[1], steps);
  });
});

type ReadyPm = Extract<ImportPmDraft, { state: "ready" }>;

/** Whether a converted sheet does what the decision says, on every row it covers. */
function carries(
  sheet: ImportConvertedSheet,
  { column }: ImportQuestion,
  { target, about, job, decided, rows }: ImportDecision,
  pmDates: readonly (number | undefined)[],
): boolean {
  assert.ok(decided);
  const option = "option" in decided ? decided.option : null;
  const value = option?.slice(option.indexOf(":") + 1) ?? null;
  const at = Number(column.split("c")[1]) - 1;
  const mapping =
    sheet.runs === "alone" ? sheet.mapping : sheet.partial_mapping;
  const rule = mapping?.rules?.find((one) => one.column === at);
  const typed = rows.every((row) =>
    sheet.types.some((one) => one.row === row && one.type === value),
  );
  const drafted = (holds: (draft: ReadyPm) => boolean) =>
    rows.every((row) => {
      const draft = asked(sheet.pms.find((one) => one.row === row));
      return draft.state === "ready"
        ? holds(draft)
        : draft.decided.includes(target);
    });
  switch (job) {
    case "asset_types":
      return typed;
    case "hierarchy":
      return rows.every((row) => sheet.parents.some((one) => one.row === row));
    case "values":
      return rule && "matches" in rule
        ? rule.matches.some(({ from, to }) => from === about && to === value)
        : typed;
    case "pms":
      return drafted(({ values, approximate }) =>
        "approximate" in decided
          ? approximate?.word === about && values.interval_days !== undefined
          : value === values.mode ||
            Number(values.interval_days) % Number.parseInt(value ?? "", 10) ===
              0,
      );
    case "fixes": {
      if (target.endsWith(":list"))
        return sheet.separators.some(
          (one) => one.column === at && one.separator === value,
        );
      const asset = mapping?.columns[at] === "installed_on";
      const pm = pmDates.includes(at);
      const iso = value === "day" ? "2026-05-04" : "2026-04-05";
      return (
        (asset || pm) &&
        (!asset || (!!rule && "order" in rule && rule.order === value)) &&
        (!pm ||
          drafted(({ values }) =>
            [values.first_due, values.last_done_on].includes(iso),
          ))
      );
    }
  }
}

it("carries every decision that isn't rejected into a converted result (#1495)", () => {
  const file = table(
    [
      ...HEADS,
      "Recurrence Type",
      "Recurrence Based On",
      "Frequency",
      "Next Due Date",
      "Category",
    ],
    [
      "A1",
      "Fan",
      "bay",
      "04/05/2026",
      "weekly",
      "schedule",
      "2",
      "04/05/2026",
      "fan",
    ],
    [
      "A1-1",
      "Fan motor",
      "annex",
      "04/05/2026",
      "monthly",
      "",
      "",
      "04/05/2026",
      "fan",
    ],
    [
      "A2",
      "Belt",
      "annex",
      "2026-10-01",
      "weekly",
      "schedule",
      "1.5",
      "",
      "a;b",
    ],
  );
  const mapping: ImportMapping = {
    ...MAPPING,
    columns: [...MAPPING.columns, null, null, null, null, null],
  };
  const kinds = {
    column: 8,
    field: "asset.type",
    options: ["Fan or blower", "Motor"],
  };
  const whole = { multiple: true, separator: "none" } as const;
  const split = { multiple: true, separator: ";" } as const;
  const timed = { interval_days: 4, mode: 5 };
  const types = { names: ["Fan or blower", "Motor"] };
  const cases: Partial<ImportReviewSheet>[] = [
    {},
    { types },
    { values: [places, kinds] },
    {
      values: [
        { ...places, cells: whole },
        { ...kinds, cells: whole },
      ],
    },
    { values: [places, { ...kinds, cells: split }] },
    { pm: timed },
    { pm: { ...timed, first_due: 3 } },
    { pm: { ...timed, first_due: 7, last_done_on: 3, interval_count: 6 } },
    { types, pm: { ...timed, first_due: 7 } },
    { mapping: undefined, values: [kinds], pm: { ...timed, first_due: 7 } },
    {
      mapping: {
        kind: "location",
        columns: mapping.columns.map((_, i) => (i === 1 ? "name" : null)),
        identify: 0,
      },
      values: [],
      pm: { first_due: 3 },
    },
  ];
  const seen = new Set<string>();
  for (const [at, more] of cases.entries()) {
    const review = assets(file, { mapping, ...more });
    const check = (decisions: ImportDecision[]) => {
      const result = review.convert(decisions);
      if (result.outcome !== "converted") return;
      const sheet = asked(result.sheets[0]);
      for (const decision of decisions) {
        const { target, job, decided } = decision;
        assert.ok(
          carries(sheet, question(review, target), decision, [
            more.pm?.first_due,
            more.pm?.last_done_on,
          ]),
          `case ${at}: ${target} ${JSON.stringify(decided)} was dropped`,
        );
        seen.add(target.endsWith(":list") ? "list" : job);
      }
    };
    const firsts: ImportDecision[] = [];
    for (const asking of review.questions) {
      const verdicts: ImportVerdict[] = [
        ...asking.options.map(({ value }) => ({ edit: value })),
        "leave_out",
        { convert: { word: asking.about, days: 30 } },
      ];
      const list = review.questions.find(
        ({ id }) => id === `${asking.column}:list`,
      );
      const separator =
        list && asking.job === "values"
          ? review.decide(list, null, {
              edit: more.values?.some(({ cells }) => cells === split)
                ? "list:;"
                : "list:none",
            })
          : null;
      const made = verdicts
        .map((verdict) => review.decide(asking, null, verdict))
        .flatMap((one) => ("refused" in one ? [] : [one]));
      for (const one of made)
        check([
          one,
          ...(separator && !("refused" in separator) ? [separator] : []),
        ]);
      firsts.push(...made.slice(0, 1));
    }
    check(firsts);
  }
  assert.deepEqual([...seen].sort(), [
    "asset_types",
    "fixes",
    "hierarchy",
    "list",
    "pms",
    "values",
  ]);
});
