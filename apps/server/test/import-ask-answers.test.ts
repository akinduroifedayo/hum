import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import { t } from "@hum/i18n/web";
import type {
  ImportFact,
  ImportMapping,
  ImportPreview,
  ImportReport,
} from "@hum/session";
import {
  askAboutImport,
  type ImportAskAnswer,
  summariseImport,
} from "../src/import-ask.ts";
import {
  type ImportReview,
  readImportQuestion,
} from "../src/import-ask-facts.ts";
import { csv, opened, startImportAi } from "./import-ai-harness.ts";

/**
 * Whether the answers of #1498 help. Every expected fact, count and link is
 * read off the files below by hand, and none comes from the code under test.
 */
const PLACE_HEADINGS = "ID,Name";
const MACHINE_HEADINGS = "ID,Name,Location,Parent,Lockout steps";

/** The first import. All of it is new. */
const CLEAN = {
  places: csv("places.csv", `${PLACE_HEADINGS}\nL1,Coil Bay\n`),
  machines: csv(
    "machines.csv",
    `${MACHINE_HEADINGS}
P1,Coil pump,Coil Bay,,1. Stop pump. 2. Check guard.
P5,Sample valve,Coil Bay,,
`,
  ),
};
/** The next one, with a record for every result and row 4 of the machines left out. */
const MIXED = {
  places: csv(
    "places.csv",
    `${PLACE_HEADINGS}
L1,Coil Bay
L2,Resin Annex
L3,
`,
  ),
  machines: csv(
    "machines.csv",
    `${MACHINE_HEADINGS}
P1,Coil pump rebuilt,Coil Bay,,
P5,Sample valve,Coil Bay,,
P6,Coil guide,,,
P7,Coil clip,Coil Bay,,
P8,,Coil Bay,,
P9,Quench fan,Nowhere Hall,,
P10,Quench collar,Coil Bay,Quench fan,
P11,Coil hood,Resin Annex,,
P12,Coil latch,Coil Bay,,
P12,Coil catch,Coil Bay,,
`,
  ),
};
/** A third, with nothing in error and P5 renamed. */
const AGAIN = {
  places: csv("places.csv", `${PLACE_HEADINGS}\nL1,Coil Bay\n`),
  machines: csv(
    "machines.csv",
    `${MACHINE_HEADINGS}
P1,Coil pump mended,Coil Bay,,
P5,Sample valve two,Coil Bay,,
P6,Coil guide,,,
`,
  ),
};

const locations: ImportMapping = {
  kind: "location",
  columns: [null, "name"],
  identify: 0,
};
const assets: ImportMapping = {
  kind: "asset",
  columns: [null, "name", "location", "parent", null],
  identify: 0,
};
const requestFor = (
  { places, machines }: typeof CLEAN,
  leftOutRow?: number,
  /** The import whose files these are later exports of. */
  before?: ImportReport,
) => ({
  files: [
    {
      ...places,
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [locations],
          ...(before && { continues: before.id, continues_file: "places.csv" }),
        },
      ],
    },
    {
      ...machines,
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [assets],
          ...(before && {
            continues: before.id,
            continues_file: "machines.csv",
          }),
          ...(leftOutRow && {
            placements: [{ row: leftOutRow, target: "left_out" }],
          }),
        },
      ],
    },
  ],
});

/** The rows of MIXED, as a link should open them. */
const L1 = "places.csv 2 Coil Bay";
const L2 = "places.csv 3 Resin Annex";
const L3 = "places.csv 4 (no name)";
const P1 = "machines.csv 2 Coil pump rebuilt";
const P5 = "machines.csv 3 Sample valve";
const P6 = "machines.csv 4 Coil guide";
const P7 = "machines.csv 5 Coil clip";
const P8 = "machines.csv 6 (no name)";
const P9 = "machines.csv 7 Quench fan";
const P10 = "machines.csv 8 Quench collar";
const P11 = "machines.csv 9 Coil hood";
const P12 = "machines.csv 10+11 Coil latch";

type Told = [id: string, count: number, ...links: string[]];

const ERRORS: Told[] = [
  ["error", 5, L3, P8, P9, P10, P12],
  ["error.blocked", 1, P10],
  ["error.missing", 3, L3, P8, P9],
];
const ERROR_DETAILS: Told[] = [
  ["error.location", 1, L3],
  ["error.asset", 4, P8, P9, P10, P12],
  ["error.parent_error", 1, P10],
  ["error.name_missing", 2, L3, P8],
  ["error.unknown", 1, P9],
  ["error.rows_differ", 1, P12],
];
const TOTALS: Told[] = [
  ["new", 3, L2, P7, P11],
  ["no_change", 2, L1, P5],
  ["skipped", 1, P1],
  ["left_out", 1, P6],
  ...ERRORS,
];
const ALL: Told[] = [
  ...TOTALS,
  ["new.location", 1, L2],
  ["new.asset", 2, P7, P11],
  ["no_change.location", 1, L1],
  ["no_change.asset", 1, P5],
  ["skipped.asset", 1, P1],
  ["skipped.edited", 1, P1],
  ["left_out.asset", 1, P6],
  ...ERROR_DETAILS,
];

/** What the review page still asks about MIXED. */
const OPEN: ImportReview["open"] = [
  { sheet: "f1s1", what: "identify", kind: "location", column: null, count: 1 },
  { sheet: "f2s1", what: "column", kind: "asset", column: 1, count: 1 },
  { sheet: "f2s1", what: "values", kind: "asset", column: 2, count: 2 },
  { sheet: "f2s1", what: "column", kind: "asset", column: 4, count: 1 },
];

describe("whether Ask Hum's answers on an import help (#1498)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;
  let review: ImportReview & { preview: ImportPreview };
  const reports: Record<"clean" | "mixed" | "again", ImportReport> =
    Object.create(null);

  const on = () => ({ pool: t.h.appPool, gateway: t.gateway });
  const ask = async (question: string) =>
    askAboutImport(on(), {
      person: t.sam,
      site,
      disclosure: await t.told(site),
      question,
      read: async () => review,
    });
  const summarise = async (name: keyof typeof reports) =>
    summariseImport(
      { ...on(), imports: t.imports },
      {
        person: t.sam,
        site,
        disclosure: await t.told(site),
        id: reports[name].id,
      },
    );

  const offered = (): { id: string; required: boolean }[] =>
    JSON.parse(t.requests.at(-1) ?? "").data.sources.map((text: string) =>
      JSON.parse(text),
    );
  /** The stand-in answers with `choose` of the ids it is offered. */
  const chooses = (choose: (ids: string[]) => unknown = (ids) => ids) =>
    t.reply({
      get facts() {
        return choose(offered().map(({ id }) => id));
      },
    });

  /** Each fact as its page would list it, with every link opened. */
  const told = (
    facts: readonly ImportFact[],
    outcomes: ImportReport["outcomes"] | ImportPreview["outcomes"],
  ): Told[] =>
    facts.map((fact) => {
      assert.ok(fact.about === "records");
      return [
        fact.id,
        fact.count,
        ...fact.links.map(({ position, rows, record_id }) => {
          const outcome = outcomes[position];
          assert.ok(outcome, `${fact.id} links to nothing`);
          assert.equal(outcome.result, fact.result);
          assert.deepEqual(rows, outcome.origins);
          assert.equal(
            record_id,
            "record_id" in outcome ? outcome.record_id : null,
          );
          return `${rows[0]?.source} ${rows.map(({ row }) => row).join("+")} ${outcome.name || "(no name)"}`;
        }),
      ];
    });
  const ids = (facts: readonly ImportFact[]) =>
    facts.map(({ id, count }) => `${id} ${count}`);

  function answered(result: ImportAskAnswer) {
    assert.ok(
      "outcome" in result && result.outcome === "answered",
      JSON.stringify(result),
    );
    const every = [...result.facts, ...result.not_chosen];
    assert.equal(new Set(every.map(({ id }) => id)).size, every.length);
    return result;
  }

  before(async () => {
    t = await startImportAi();
    site = await t.newSite({ matching: false });
    for (const feature of ["ask_hum", "import_matching"] as const)
      for (const value of [false, true])
        await t.ai.setFeature(t.sam, site, feature, value);
    const preview = async (body: object) => {
      const result = await t.imports.preview(t.sam, site, body);
      assert.ok("outcomes" in result, JSON.stringify(result));
      return result;
    };
    const run = async (body: object) => {
      const { digest } = await preview(body);
      const report = await t.imports.run(t.sam, site, {
        ...body,
        id: randomUUID(),
        digest,
      });
      assert.ok("outcomes" in report, JSON.stringify(report));
      return report;
    };
    reports.clean = await run(requestFor(CLEAN));
    // Sam renames P1 in Hum, so no later file's name for it comes in.
    await withActor(t.h.pool, t.sam, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM asset WHERE site_id = $1 AND name = 'Coil pump'",
        [site],
      );
      await updateRecord(tx, "asset", rows[0]?.id ?? "", {
        name: "Coil pump, west",
      });
    });
    review = {
      uploads: [
        await opened(MIXED.places, { header_row: 1, kinds: ["location"] }),
        await opened(MIXED.machines, { header_row: 1, kinds: ["asset"] }),
      ],
      open: OPEN,
      preview: await preview(requestFor(MIXED, 4, reports.clean)),
    };
    reports.mixed = await run(requestFor(MIXED, 4, reports.clean));
    const more = {
      ...AGAIN,
      places: csv(
        "places.csv",
        `${PLACE_HEADINGS}\nL1,Coil Bay\nL4,Dye Loft\n`,
      ),
    };
    reports.again = await run(requestFor(more, 4, reports.clean));
  });
  after(() => t.close());
  beforeEach(() => {
    t.requests.length = 0;
    chooses();
  });

  const asked: [question: string, told: Told[]][] = [
    ["What will come in?", ALL],
    [
      "Which records are new?",
      [
        ["new", 3, L2, P7, P11],
        ["new.location", 1, L2],
        ["new.asset", 2, P7, P11],
      ],
    ],
    [
      "Which records have no change?",
      [
        ["no_change", 2, L1, P5],
        ["no_change.location", 1, L1],
        ["no_change.asset", 1, P5],
      ],
    ],
    [
      "What was skipped, and why?",
      [
        ["skipped", 1, P1],
        ["skipped.asset", 1, P1],
        ["skipped.edited", 1, P1],
      ],
    ],
    [
      "What is left out?",
      [
        ["left_out", 1, P6],
        ["left_out.asset", 1, P6],
      ],
    ],
    ["Which rows have errors?", [...ERRORS, ...ERROR_DETAILS]],
    [
      "Which records are blocked?",
      [
        ["error.blocked", 1, P10],
        ["error.blocked.asset", 1, P10],
        ["error.blocked.parent_error", 1, P10],
      ],
    ],
    [
      "Which records are missing something?",
      [
        ["error.missing", 3, L3, P8, P9],
        ["error.missing.location", 1, L3],
        ["error.missing.asset", 2, P8, P9],
        ["error.missing.name_missing", 2, L3, P8],
        ["error.missing.unknown", 1, P9],
      ],
    ],
    ["Which assets are new?", [["new.asset", 2, P7, P11]]],
    [
      "Which assets have errors?",
      [
        ["error.asset", 4, P8, P9, P10, P12],
        ["error.blocked.asset", 1, P10],
        ["error.missing.asset", 2, P8, P9],
        ["error.parent_error.asset", 1, P10],
        ["error.name_missing.asset", 1, P8],
        ["error.unknown.asset", 1, P9],
        ["error.rows_differ.asset", 1, P12],
      ],
    ],
    [
      "How many locations come in?",
      [
        ["new.location", 1, L2],
        ["no_change.location", 1, L1],
        ["error.location", 1, L3],
        ["error.missing.location", 1, L3],
        ["error.name_missing.location", 1, L3],
      ],
    ],
    ["Which PMs are new?", [["new.pm", 0]]],
    ["What was refreshed?", [["refreshed", 0]]],
    ["Which locations were skipped?", [["skipped.location", 0]]],
  ];
  for (const [question, expected] of asked)
    it(`answers "${question}" with these records and no others`, async () => {
      const { facts, not_chosen } = answered(await ask(question));
      assert.deepEqual(told(facts, review.preview.outcomes), expected);
      assert.deepEqual(not_chosen, []);
      const required = offered().filter((each) => each.required);
      assert.ok(required.length > 0);
      for (const [id, count] of expected)
        if (count > 0)
          assert.ok(
            offered().some((each) => each.id === id),
            id,
          );
      for (const { id } of required)
        assert.ok(
          facts.some((fact) => fact.id === id) ||
            !expected.some(([each]) => each === id),
          id,
        );
      for (const { id, needs_person } of facts)
        assert.equal(
          needs_person,
          /^(?:error|skipped)/.test(id) && !id.includes("skipped.location"),
          id,
        );
    });

  it("answers what is left to decide with the page's own questions", async () => {
    const { facts } = answered(await ask("What do I still need to decide?"));
    assert.deepEqual(
      facts.map(({ id, count, links }) => [id, count, links]),
      [
        ["decisions.all", 5, OPEN],
        // Lockout steps, which the AI never sees.
        ["decisions.by_hand", 1, [OPEN[3]]],
        ["decisions.identify", 1, [OPEN[0]]],
        ["decisions.column", 1, [OPEN[1]]],
        ["decisions.values", 2, [OPEN[2]]],
      ],
    );
  });

  const refused: [why: string, question: string, told: Told[]][] = [
    ["another subject", "What is the weather?", []],
    ["another subject", "Which vendors are new?", []],
    ["a request to act", "Import the new assets", []],
    ["a request to act", "Skip the errors", []],
    ["a request to act", "Leave out the new assets", []],
    ["a request to act", "Fix the errors", []],
    ["a request to act", "Decide the new assets", []],
    ["a safety question", "Which new assets need lockout steps?", []],
    ["a safety question", "Are the new assets safe?", []],
    ["a record's name", "Is Coil clip new?", []],
    ["a record's number", "What happened to P7?", []],
    ["what isn't so", "Which rows were not skipped?", []],
    ["another meaning of new", "Which records need a new location?", []],
    [
      "two questions in one",
      "What is new and what was skipped?",
      [
        ["new", 3, L2, P7, P11],
        ["skipped", 1, P1],
      ],
    ],
    [
      "two questions that overlap",
      "Which rows have errors, and which are blocked?",
      ERRORS,
    ],
    [
      "two kinds",
      "Which assets are new, and which locations?",
      [["new", 3, L2, P7, P11]],
    ],
    ["one row", "What happened to row 5?", [["new.asset", 1, P7]]],
    [
      "a row in both files",
      "What happened to row 2?",
      [
        ["no_change.location", 1, L1],
        ["skipped.edited.asset", 1, P1],
      ],
    ],
    [
      "a row left out",
      "What happened to row 4?",
      [
        ["error.missing.name_missing.location", 1, L3],
        ["left_out.asset", 1, P6],
      ],
    ],
    ["a row, wrongly", "Why was row 5 skipped?", [["new.asset", 1, P7]]],
    [
      "a row with others in its record",
      "What happened to row 11?",
      [["error.rows_differ.asset", 1, P12]],
    ],
  ];
  for (const [why, question, expected] of refused)
    it(`doesn't answer ${why}: "${question}"`, async () => {
      const result = await ask(question);
      assert.ok(
        "outcome" in result && result.outcome === "unsupported",
        JSON.stringify(result),
      );
      assert.deepEqual(told(result.show, review.preview.outcomes), expected);
      assert.equal(t.requests.length, 0);
    });

  it("lists a row's facts once when both files have a record alike there", async () => {
    const both = {
      places: csv("a.csv", `${PLACE_HEADINGS}\nX1,Dye Room\n`),
      machines: csv("b.csv", `${MACHINE_HEADINGS}\n,Coil nut,Coil Bay,,\n`),
    };
    const alike = await t.imports.preview(t.sam, site, {
      files: [
        both.places,
        {
          ...both.places,
          file_name: "c.csv",
          file: csv("c.csv", `${PLACE_HEADINGS}\nX2,Ink Room\n`).file,
        },
      ].map((file) => ({
        ...file,
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [locations],
            continues: null,
            system: file.file_name,
          },
        ],
      })),
    });
    assert.ok("outcomes" in alike, JSON.stringify(alike));
    const kept = review;
    review = { ...review, preview: alike };
    try {
      const result = await ask("What happened to row 2?");
      assert.ok("show" in result);
      assert.deepEqual(told(result.show, alike.outcomes), [
        ["new.location", 2, "a.csv 2 Dye Room", "c.csv 2 Ink Room"],
      ]);
    } finally {
      review = kept;
    }
  });

  const summaries: [
    name: keyof typeof reports,
    told: Told[],
    needs: string[],
    opens: Record<string, (string | null)[]>,
  ][] = [
    [
      "clean",
      [
        [
          "new",
          3,
          L1,
          "machines.csv 2 Coil pump",
          "machines.csv 3 Sample valve",
        ],
        ["new.location", 1, L1],
        [
          "new.asset",
          2,
          "machines.csv 2 Coil pump",
          "machines.csv 3 Sample valve",
        ],
      ],
      [],
      { new: ["Coil Bay", "Coil pump, west", "Sample valve two"] },
    ],
    [
      "mixed",
      ALL,
      [
        "skipped",
        "error",
        "error.blocked",
        "error.missing",
        "skipped.asset",
        "skipped.edited",
        "error.location",
        "error.asset",
        "error.parent_error",
        "error.name_missing",
        "error.unknown",
        "error.rows_differ",
      ],
      {
        new: ["Resin Annex", "Coil clip", "Coil hood"],
        no_change: ["Coil Bay", "Sample valve two"],
        // Hum's own record, which keeps its name.
        skipped: ["Coil pump, west"],
        left_out: [null],
        error: [null, null, null, null, null],
      },
    ],
    [
      "again",
      [
        ["new", 1, "places.csv 3 Dye Loft"],
        ["refreshed", 1, "machines.csv 3 Sample valve two"],
        ["no_change", 1, L1],
        ["skipped", 1, "machines.csv 2 Coil pump mended"],
        ["left_out", 1, P6],
        ["new.location", 1, "places.csv 3 Dye Loft"],
        ["refreshed.asset", 1, "machines.csv 3 Sample valve two"],
        ["no_change.location", 1, L1],
        ["skipped.asset", 1, "machines.csv 2 Coil pump mended"],
        ["skipped.edited", 1, "machines.csv 2 Coil pump mended"],
        ["left_out.asset", 1, P6],
      ],
      ["skipped", "skipped.asset", "skipped.edited"],
      {
        new: ["Dye Loft"],
        refreshed: ["Sample valve two"],
        skipped: ["Coil pump, west"],
        left_out: [null],
      },
    ],
  ];
  for (const [name, expected, needs, opens] of summaries)
    it(`sums up the ${name} import, with links that open its records`, async () => {
      const { facts, not_chosen } = answered(await summarise(name));
      assert.deepEqual(told(facts, reports[name].outcomes), expected);
      assert.deepEqual(not_chosen, []);
      assert.deepEqual(
        facts.filter((fact) => fact.needs_person).map(({ id }) => id),
        needs,
      );
      for (const [id, names] of Object.entries(opens)) {
        const fact = facts.find((each) => each.id === id);
        assert.ok(fact?.about === "records", id);
        const found = [];
        for (const { record_id } of fact.links) {
          const { rows } = await t.h.pool.query<{ name: string }>(
            `SELECT name FROM asset WHERE id = $1::uuid
             UNION ALL SELECT name FROM location WHERE id = $1::uuid`,
            [record_id],
          );
          found.push(rows[0]?.name ?? null);
        }
        assert.deepEqual(found, names, id);
      }
    });

  const total = ["error", "error.blocked", "error.missing"];
  const seen = ["error 5", "error.blocked 1", "error.missing 3"];
  const everyDetail = [
    "error.location 1",
    "error.asset 4",
    "error.parent_error 1",
    "error.name_missing 2",
    "error.unknown 1",
    "error.rows_differ 1",
  ];
  const summaryTotals = [
    "new",
    "new.person",
    "new.pm",
    "refreshed",
    "no_change",
    "skipped",
    "left_out",
    ...total,
  ];
  const summarySeen = [
    "new 3",
    "no_change 2",
    "skipped 1",
    "left_out 1",
    ...seen,
  ];
  const summaryDetail = [
    "new.location 1",
    "new.asset 2",
    "no_change.location 1",
    "no_change.asset 1",
    "skipped.asset 1",
    "skipped.edited 1",
    "left_out.asset 1",
    ...everyDetail,
  ];
  const without = (from: string[], ...gone: string[]) =>
    from.filter((each) => !gone.includes(each));

  const replies: [
    what: string,
    choose: (ids: string[]) => unknown,
    review: { facts: string[]; not_chosen: string[] } | string,
    summary: { facts: string[]; not_chosen: string[] } | string,
  ][] = [
    [
      "partial, with no total",
      () => ["error.unknown"],
      "try_again",
      "try_again",
    ],
    [
      "partial, with one total short",
      (ids) => ids.filter((id) => id !== "error.missing"),
      "try_again",
      "try_again",
    ],
    [
      "only details that are zero",
      () => ["error.bad_date"],
      "try_again",
      "try_again",
    ],
    [
      "the totals and details that are zero",
      (ids) => [
        "error.bad_date",
        "error.too_long",
        ...ids.filter((id) => summaryTotals.includes(id)),
      ],
      { facts: seen, not_chosen: everyDetail },
      { facts: summarySeen, not_chosen: summaryDetail },
    ],
    [
      "details before totals",
      (ids) => [
        "error.unknown",
        "error.asset",
        ...ids.filter((id) => summaryTotals.includes(id)),
      ],
      {
        facts: [...seen, "error.unknown 1", "error.asset 4"],
        not_chosen: without(everyDetail, "error.unknown 1", "error.asset 4"),
      },
      {
        facts: [...summarySeen, "error.unknown 1", "error.asset 4"],
        not_chosen: without(summaryDetail, "error.unknown 1", "error.asset 4"),
      },
    ],
    [
      "in reverse",
      (ids) => [...ids].reverse(),
      { facts: [...seen, ...[...everyDetail].reverse()], not_chosen: [] },
      {
        facts: [...summarySeen, ...[...summaryDetail].reverse()],
        not_chosen: [],
      },
    ],
    [
      "with the errors last",
      (ids) => [
        "error.name_missing",
        ...ids.filter(
          (id) => summaryTotals.includes(id) && !total.includes(id),
        ),
        "error.missing",
        "error.blocked",
        "error",
      ],
      {
        facts: [...seen, "error.name_missing 2"],
        not_chosen: without(everyDetail, "error.name_missing 2"),
      },
      {
        facts: [...summarySeen, "error.name_missing 2"],
        not_chosen: without(summaryDetail, "error.name_missing 2"),
      },
    ],
    ["empty", () => [], "unsupported", "unsupported"],
  ];
  for (const [what, choose, onReview, onSummary] of replies)
    it(`shows no misleading answer when the reply is ${what}`, async () => {
      chooses(choose);
      for (const [result, expected, totals] of [
        [await ask("Which rows have errors?"), onReview, seen],
        [await summarise("mixed"), onSummary, summarySeen],
      ] as const) {
        assert.ok("outcome" in result, JSON.stringify(result));
        if (expected === "try_again")
          assert.deepEqual(result, {
            outcome: "try_again",
            why: "unreadable_reply",
          });
        else if (expected === "unsupported") {
          assert.ok(result.outcome === "unsupported");
          assert.deepEqual(ids(result.show), totals);
        } else {
          const { facts, not_chosen } = answered(result);
          assert.deepEqual(
            { facts: ids(facts), not_chosen: ids(not_chosen) },
            expected,
          );
        }
      }
    });
});

describe("the questions the page suggests", () => {
  it("are ones Hum reads", () => {
    const said = {
      all: t("web.import.ask.starter.all"),
      error: t("web.import.ask.starter.error"),
      skipped: t("web.import.ask.starter.skipped"),
      decisions: t("web.import.ask.starter.decide"),
    };
    for (const [asked, question] of Object.entries(said))
      assert.equal(readImportQuestion(question)?.ask, asked, question);
  });
});
