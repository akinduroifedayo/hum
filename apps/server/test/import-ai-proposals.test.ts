import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import {
  assetTypeDrawings,
  type ImportTable,
  readImportCsv,
} from "@hum/session";
import {
  createAiGateway,
  createAiService,
  parseAiConfig,
  projectPayload,
} from "../src/ai.ts";
import {
  assetTypeQuestions,
  parentQuestion,
  parentsBy,
} from "../src/import-ai-assets.ts";
import { type ImportAiFile, importAiInput } from "../src/import-ai-input.ts";
import {
  intervalQuestion,
  intervalQuestions,
  modeQuestions,
  pmDrafts,
} from "../src/import-ai-pms.ts";
import {
  decideImport,
  type ImportDecision,
  type ImportQuestion,
  type ImportScope,
  type ImportVerdict,
  openImportScope,
  placeRows,
  proposalInput,
  readProposals,
} from "../src/import-ai-proposals.ts";
import {
  dateOrderQuestion,
  listQuestion,
  valueQuestions,
} from "../src/import-ai-values.ts";
import {
  certifiedGroup,
  type Job,
  type Model,
  runImportAiBench,
} from "./import-fixtures/ai-bench.ts";
import { fixtures } from "./import-fixtures/cases.ts";
import { startSyncHarness } from "./sync-harness.ts";

function table(headers: string[], ...cells: string[][]): ImportTable {
  return {
    headers,
    header_row: 1,
    rows: cells.map((row, index) => ({ row: index + 2, cells: row })),
  };
}

function open(...sources: ImportTable[]): ImportScope {
  const scope = openImportScope([{ sources }]);
  assert.ok(scope);
  return scope;
}

function asked<T>(question: T | null): T {
  assert.ok(question);
  return question;
}

const claim = (target: string, value: string, reason = "It fits.") => ({
  target,
  values: [value],
  reason,
});

const packetsOf = (scope: ImportScope, questions: ImportQuestion[]) =>
  (proposalInput(scope, questions)?.data.columns ?? []).map((text) =>
    JSON.parse(text),
  );

function answer(
  scope: ImportScope,
  questions: ImportQuestion[],
  proposals: unknown[],
) {
  const input = proposalInput(scope, questions);
  assert.ok(input);
  const read = readProposals(input, questions, { proposals });
  assert.ok(read);
  return read;
}

/** What each question came to: the option proposed, or why there is none. */
function outcomes(
  scope: ImportScope,
  questions: ImportQuestion[],
  proposals: unknown[],
) {
  return answer(scope, questions, proposals).proposals.map((p) =>
    p.group === "needs_a_look" ? p.option : p.why,
  );
}

function decided(question: ImportQuestion, verdict: ImportVerdict) {
  const decision = decideImport(question, null, verdict);
  assert.ok(!("refused" in decision), JSON.stringify(decision));
  return decision;
}

const statuses = ["Closed", "To plan", "Planned"].map((hum) => ({ hum }));
const statusOf = (scope: ImportScope) =>
  asked(
    valueQuestions(scope, {
      column: "f1s1c2",
      field: { hum: "status" },
      options: statuses,
    }),
  );
const types = [
  { id: "t-pump", name: "Pump" },
  { id: "t-fan", name: "Fan or blower" },
  { id: "t-motor", name: "Motor" },
];

describe("import proposals for values, types, parents and PMs (#1495)", () => {
  it("proposes one Hum value for each distinct value, over every row", () => {
    const rows = Array.from({ length: 60 }, (_, at) => [
      `W${at}`,
      at % 2 ? "Closed" : "On hold",
    ]);
    const scope = open(table(["ID", "Status"], ...rows));
    const questions = statusOf(scope);
    assert.deepEqual(packetsOf(scope, questions), [
      {
        sheet: "f1s1",
        id: "f1s1c2:status:1",
        ask: "status",
        header: "status",
        value: "on hold",
      },
      {
        sheet: "f1s1",
        id: "f1s1c2:status:2",
        ask: "status",
        header: "status",
        value: "closed",
      },
    ]);
    const { proposals, refused } = answer(scope, questions, [
      claim("f1s1c2:status:2", "status:Closed", "The word is the same."),
    ]);
    assert.deepEqual(refused, []);
    assert.deepEqual(
      proposals.map(({ rows, ...rest }) => ({ ...rest, rows: rows.length })),
      [
        {
          group: "cant_place",
          target: "f1s1c2:status:1",
          about: "On hold",
          why: "no_answer",
          rows: 30,
        },
        {
          group: "needs_a_look",
          target: "f1s1c2:status:2",
          about: "Closed",
          option: "status:Closed",
          reason: "The word is the same.",
          rows: 30,
        },
      ],
    );
  });

  it("asks nothing about a value that lost a word, holds several, or is past the 50 sent", () => {
    const scope = open(
      table(
        ["ID", "Status"],
        ["1", "Glintkiln hold"],
        ["2", "Open; closed"],
        ["3", "-"],
        ["4", "open"],
      ),
    );
    const questions = statusOf(scope);
    assert.deepEqual(
      packetsOf(scope, questions).map(({ value }) => value),
      ["open"],
    );
    assert.deepEqual(outcomes(scope, questions, []), [
      "value_masked",
      "several_values",
      "value_masked",
      "no_answer",
    ]);

    const words = "active closed open done hold draft paused".split(" ");
    const many = words.flatMap((a) => words.map((b) => `${a} ${b}`));
    const long = open(
      table(["ID", "Status"], ...[...many, ...words].map((v) => ["1", v])),
    );
    const sent = packetsOf(long, statusOf(long));
    assert.equal(sent.length, 50);
    assert.equal(
      outcomes(long, statusOf(long), []).filter((w) => w === "past_limit")
        .length,
      many.length + words.length - 50,
    );
  });

  it("infers nothing from a heading that lost a word", () => {
    const people = open(
      table(["Supervisor Name", "ID"], ["Coil pump", "1"], ["Fan", "2"]),
    );
    assert.equal(
      JSON.parse(people.input.data.columns[0] ?? "").header,
      "[masked] name",
    );
    const questions = [
      ...asked(assetTypeQuestions(people, { column: "f1s1c1", types })),
      asked(parentQuestion(people, { name: "f1s1c1" })),
      asked(listQuestion(people, "f1s1c1")),
    ];
    assert.equal(proposalInput(people, questions), null);

    const status = open(table(["ID", "Vexa Status"], ["1", "Closed"]));
    assert.equal(proposalInput(status, statusOf(status)), null);
  });

  it("has no question about steps, checklists or a column that isn't there", () => {
    const steps = "1. Stop tumbler.\n2. Check guard.";
    const scope = open(
      table(["Name", "Status", "Steps"], ["Fan", steps, steps]),
    );
    for (const column of ["f1s1c2", "f1s1c3", "f1s1c4", "f2s1c1", "f0s1c1", ""])
      assert.equal(
        valueQuestions(scope, {
          column,
          field: { hum: "status" },
          options: statuses,
        }),
        null,
      );
    assert.equal(assetTypeQuestions(scope, { column: "f1s1c3", types }), null);
    assert.equal(
      parentQuestion(scope, { name: "f1s1c1", number: "f1s1c3" }),
      null,
    );
    assert.equal(listQuestion(scope, "f1s1c3"), null);
  });

  it("refuses what a reply may not claim", () => {
    const scope = open(
      table(["ID", "Status", "Due Date"], ["1", "open", "30/09/2026"]),
    );
    const dates = asked(dateOrderQuestion(scope, "f1s1c3"));
    const questions = [...statusOf(scope), dates];
    const status = "f1s1c2:status:1";
    const good = claim(status, "status:Closed");
    const cases: [unknown[], string][] = [
      [[good, good], "no_answer"],
      [[{ ...good, group: "Hum is sure" }], "no_answer"],
      [[{ ...good, confidence: 1 }], "no_answer"],
      [[claim(status, "Closed")], "no_answer"],
      [[claim(status, "status:Cancelled")], "no_answer"],
      [
        [claim(status, "status:Closed", "Lock out the fan first.")],
        "no_answer",
      ],
      [[claim("f1s1c2", "status:Closed")], "no_answer"],
      [[claim(status, "dates:day_first")], "not_an_option"],
      [
        [{ ...good, values: ["status:Closed", "status:To plan"] }],
        "several_answers",
      ],
    ];
    for (const [proposals, why] of cases)
      assert.equal(outcomes(scope, questions, proposals)[0], why);
    const input = asked(proposalInput(scope, questions));
    for (const reply of [null, [], { proposals: {} }, { sure: true }])
      assert.equal(readProposals(input, questions, reply), null);
  });

  it("picks no winner when one text gets two answers", () => {
    const scope = open(table(["ID", "Status"], ["1", "open"], ["2", "OPEN"]));
    const questions = statusOf(scope);
    const [one = "", two = ""] = questions.map(({ id }) => id);
    assert.deepEqual(
      outcomes(scope, questions, [
        claim(one, "status:Closed"),
        claim(two, "status:To plan"),
      ]),
      ["conflicting", "conflicting"],
    );
    assert.deepEqual(
      outcomes(scope, questions, [
        claim(one, "status:To plan"),
        claim(two, "status:To plan"),
      ]),
      ["status:To plan", "status:To plan"],
    );
  });

  it("lets two sheets answer the same value differently", () => {
    const sheet = table(["ID", "Status"], ["1", "active"]);
    const scope = open(sheet, sheet);
    const questions = [
      ["f1s1c2", "In service"],
      ["f1s2c2", "To plan"],
    ].flatMap(([column = "", hum = ""]) =>
      asked(
        valueQuestions(scope, {
          column,
          field: { hum: "status" },
          options: [{ hum }],
        }),
      ),
    );
    assert.deepEqual(
      outcomes(scope, questions, [
        claim("f1s1c2:status:1", "status:In service"),
        claim("f1s2c2:status:1", "status:To plan"),
      ]),
      ["status:In service", "status:To plan"],
    );
  });

  it("never sends a name the site wrote, and takes no answer with one", () => {
    const scope = open(
      table(["Name", "Category"], ["Coil pump", "open"], ["Vexa rig", "done"]),
    );
    const wire = (questions: ImportQuestion[]) =>
      JSON.stringify(proposalInput(scope, questions));
    const crew = "category:Vexa Quillbeam crew";
    const mixed = asked(
      valueQuestions(scope, {
        column: "f1s1c2",
        field: { hum: "category" },
        options: ["Vexa Quillbeam crew", { hum: "Inspection" }],
      }),
    );
    assert.match(wire(mixed), /category:Inspection/);
    assert.doesNotMatch(wire(mixed), /vexa|quillbeam|crew/i);
    const [first, second] = mixed.map(({ id }) => id);
    assert.deepEqual(
      outcomes(scope, mixed, [
        claim(first ?? "", crew),
        claim(second ?? "", "category:Inspection"),
      ]),
      ["no_answer", "category:Inspection"],
    );
    const question = asked(mixed[0] ?? null);
    assert.equal(decided(question, { edit: crew }).decided, crew);
    const forged = {
      group: "needs_a_look",
      target: question.id,
      about: question.about,
      option: crew,
      reason: "It fits.",
      rows: [2],
    } as const;
    assert.deepEqual(decideImport(question, forged, "accept"), {
      refused: "not_an_option",
    });

    for (const named of [
      { field: { hum: "category" }, options: ["Vexa Quillbeam crew"] },
      { field: "Vexa Quillbeam rating", options: [{ hum: "High" }] },
    ]) {
      const own = asked(valueQuestions(scope, { column: "f1s1c2", ...named }));
      assert.equal(proposalInput(scope, own), null);
      assert.equal(own[0]?.options.length, 1);
    }
  });

  it("sends a type only by the name Hum ships, also after a site renames a starter", () => {
    const scope = open(
      table(["Name"], ["Coil pump"], ["Vexa Quillbeam rig"], ["Motor"]),
    );
    // Motor's own row, renamed: a starter key doesn't prove a name.
    const renamed = { starter_key: "01", name: "Vexa Quillbeam rig" };
    const questions = asked(
      assetTypeQuestions(scope, {
        column: "f1s1c1",
        types: [renamed, { name: "Pump" }],
      }),
    );
    const input = asked(proposalInput(scope, questions));
    assert.deepEqual(input.data.kinds, ["type:Pump"]);
    assert.deepEqual(
      input.data.columns.map((text) => JSON.parse(text).contains),
      ["pump"],
    );
    assert.doesNotMatch(JSON.stringify(input), /vexa|quillbeam|rig/i);
    const rig = asked(
      questions.find(({ about }) => about === "vexa quillbeam rig") ?? null,
    );
    assert.deepEqual(decided(rig, { edit: `type:${renamed.name}` }).rows, [3]);
    assert.deepEqual(
      readProposals(input, questions, {
        proposals: [claim("f1s1c1:type:1", `type:${renamed.name}`)],
      })?.proposals.map((p) => p.group),
      ["cant_place", "cant_place"],
    );
  });

  it("offers a bulk fix only where the rows show it", () => {
    const due = (...dates: string[]) => {
      const scope = open(table(["Due Date"], ...dates.map((d) => [d])));
      return outcomes(
        scope,
        [asked(dateOrderQuestion(scope, "f1s1c1"))],
        [claim("f1s1c1:dates", "dates:day_first")],
      );
    };
    assert.deepEqual(due("04/05/2026", "30/09/2026"), ["dates:day_first"]);
    assert.deepEqual(due("04/05/2026"), ["no_evidence"]);
    assert.deepEqual(due("04/05/2026", "09/30/2026"), ["no_evidence"]);
    assert.deepEqual(due("04/05/2026", "30/09/2026", "09/30/2026"), [
      "no_evidence",
    ]);
    assert.deepEqual(due("2026-05-04", "31/02/2026"), []);

    const list = (...cells: string[]) => {
      const scope = open(table(["Teams"], ...cells.map((c) => [c])));
      return outcomes(
        scope,
        [asked(listQuestion(scope, "f1s1c1"))],
        [claim("f1s1c1:list", "list:semicolon")],
      );
    };
    assert.deepEqual(list("Red;Blue", "Red"), ["list:semicolon"]);
    assert.deepEqual(list("Red;Blue", "Red/Blue"), ["no_evidence"]);
    assert.deepEqual(list("Red"), []);
  });

  it("applies a confirmed type rule to rows the AI never saw, and leaves a tie alone", () => {
    const rows = Array.from({ length: 30 }, (_, at) => [`Quench fan ${at}`]);
    rows.push(["Coil PUMPS"], ["Pump motor"], ["Pumphouse door"], [""]);
    const scope = open(table(["Asset Name"], ...rows));
    const questions = asked(
      assetTypeQuestions(scope, { column: "f1s1c1", types }),
    );
    const input = asked(proposalInput(scope, questions));
    assert.deepEqual(
      input.data.columns.map((text) => JSON.parse(text).contains),
      ["pump", "fan", "blower", "motor"],
    );
    assert.doesNotMatch(JSON.stringify(input.data), /quench|coil|house/i);

    const { proposals } = readProposals(input, questions, {
      proposals: questions.map(({ id, about }) =>
        claim(id, about === "blower" ? "type:Fan or blower" : "type:Pump"),
      ),
    }) ?? { proposals: [] };
    assert.deepEqual(
      proposals.map(({ about, rows }) => [about, rows.length]),
      [
        ["pump", 2],
        ["fan", 30],
        ["motor", 1],
      ],
    );

    const [pump, fan, , motor] = questions as [
      ImportQuestion,
      ImportQuestion,
      ImportQuestion,
      ImportQuestion,
    ];
    const placed = placeRows("f1s1", [
      decided(pump, { edit: "type:Pump" }),
      decided(fan, { edit: "type:Fan or blower" }),
      decided(motor, { edit: "type:Motor" }),
    ]);
    assert.equal(placed.options.size, 31);
    assert.equal(placed.options.get(32), "type:Pump");
    assert.deepEqual(placed.conflicts, [
      { row: 33, options: ["type:Pump", "type:Motor"] },
    ]);
  });

  it("sends the same type question whatever the names say", () => {
    const sent = (...names: string[]) => {
      const scope = open(table(["Asset Name"], ...names.map((n) => [n])));
      return packetsOf(
        scope,
        asked(
          assetTypeQuestions(scope, {
            column: "f1s1c1",
            types,
            typed: names,
          }),
        ),
      );
    };
    assert.deepEqual(sent("Coil pump"), sent("Vexa Quillbeam"));
  });

  it("proposes parents from names or numbers, and never picks between two", () => {
    const scope = open(
      table(
        ["Asset ID", "Name", "Parent Asset"],
        ["L-1", "Line 1", ""],
        ["L-1-1", "Line 1 pump", ""],
        ["L-1-1-1", "Line 1 pump motor", ""],
        ["L-10", "Line 10", ""],
        ["C-1", "Coil pump", ""],
        ["C-2", "Coil pump", ""],
        ["C-3", "Coil pump valve", ""],
        ["L-1-2", "Line 1 fan", "Line 10"],
      ),
    );
    const columns = { name: "f1s1c2", number: "f1s1c1", parent: "f1s1c3" };
    assert.deepEqual(parentsBy(scope, columns, "parent:name"), {
      linked: [
        { row: 3, parent: 2 },
        { row: 4, parent: 3 },
      ],
      unclear: [{ row: 8, matches: [6, 7] }],
    });
    assert.deepEqual(parentsBy(scope, columns, "parent:number")?.linked, [
      { row: 3, parent: 2 },
      { row: 4, parent: 3 },
    ]);

    const question = asked(parentQuestion(scope, columns));
    const { proposals } = answer(
      scope,
      [question],
      [claim("f1s1:parent", "parent:name", "Names repeat the name above.")],
    );
    assert.deepEqual(
      proposals.map(({ group, rows }) => [group, rows]),
      [["needs_a_look", [3, 4]]],
    );
    assert.doesNotMatch(
      JSON.stringify(packetsOf(scope, [question])),
      /line|coil|L-1/i,
    );
    assert.equal(
      parentQuestion(open(table(["Name"], ["A"]), table(["ID"], ["1"])), {
        name: "f1s1c1",
        number: "f1s2c1",
      }),
      null,
    );
  });

  it("reads PMs into drafts that stay Switched off, and leaves an undecided interval empty", () => {
    const steps = "1. Stop tumbler.\n2. Check guard.";
    const scope = open(
      table(
        [
          "Name",
          "Frequency",
          "Recurrence Type",
          "Recurrence Based On",
          "Steps",
        ],
        ["Fan review", "2", "weekly", "schedule", steps],
        ["Belt review", "1", "monthly", "completion", steps],
        ["Oil review", "soon", "weekly", "", steps],
      ),
    );
    const files = structuredClone(scope.files);
    const intervals = asked(intervalQuestions(scope, "f1s1c3"));
    const modes = asked(modeQuestions(scope, "f1s1c4"));
    const read = answer(
      scope,
      [...intervals, ...modes],
      [
        claim("f1s1c3:interval:1", "interval:7 days"),
        claim("f1s1c4:mode:1", "mode:fixed"),
      ],
    );
    const accept = (questions: ImportQuestion[], at: number) => {
      const question = asked(questions[at] ?? null);
      const proposal = read.proposals.find(
        ({ target }) => target === question.id,
      );
      const decision = decideImport(question, proposal ?? null, "accept");
      assert.ok(!("refused" in decision));
      return decision;
    };
    const sheet = { sheet: "f1s1", count: "f1s1c2" };
    assert.deepEqual(
      pmDrafts(scope, sheet, [accept(intervals, 0), accept(modes, 0)]),
      [
        { row: 2, interval_days: "14", mode: "fixed", switched_off: true },
        { row: 3, interval_days: null, mode: null, switched_off: true },
        { row: 4, interval_days: null, mode: null, switched_off: true },
      ],
    );
    assert.deepEqual(scope.files, files);
    assert.doesNotMatch(
      JSON.stringify(proposalInput(scope, [...intervals, ...modes])?.data),
      /tumbler|guard|review/i,
    );
  });

  it("drafts a PM due every interval when no column counts them", () => {
    const steps = "1. Stop tumbler.\n2. Check guard.";
    const scope = open(table(["Steps", "Recurrence Type"], [steps, "weekly"]));
    const [weekly] = asked(intervalQuestions(scope, "f1s1c2"));
    const decision = decided(asked(weekly ?? null), {
      edit: "interval:7 days",
    });
    assert.deepEqual(
      pmDrafts(scope, { sheet: "f1s1", count: null }, [decision]),
      [{ row: 2, interval_days: "7", mode: null, switched_off: true }],
    );
    for (const at of [
      { sheet: "f1s2", count: null },
      { sheet: "f1s1", count: "f1s1c1" },
      { sheet: "f1s1", count: "f1s2c1" },
    ])
      assert.equal(pmDrafts(scope, at, [decision]), null);
  });

  it("gives the audit trail accepted, edited or rejected with its rows", () => {
    const scope = open(
      table(["ID", "Status"], ["1", "open"], ["2", "open"], ["3", "done"]),
    );
    const questions = statusOf(scope);
    const [first] = answer(scope, questions, [
      claim("f1s1c2:status:1", "status:To plan", "Open work."),
    ]).proposals;
    const question = asked(questions[0] ?? null);
    const proposal = asked(first ?? null);
    const record = {
      job: "values",
      sheet: "f1s1",
      target: "f1s1c2:status:1",
      about: "open",
      proposed: "status:To plan",
      reason: "Open work.",
      rows: [2, 3],
      row_count: 2,
    };
    const cases: [ImportVerdict, Partial<ImportDecision>][] = [
      ["accept", { outcome: "accepted", decided: "status:To plan" }],
      [
        { edit: "status:To plan" },
        { outcome: "accepted", decided: "status:To plan" },
      ],
      [
        { edit: "status:Planned" },
        { outcome: "edited", decided: "status:Planned" },
      ],
      ["reject", { outcome: "rejected", decided: null }],
    ];
    for (const [verdict, rest] of cases)
      assert.deepEqual(decideImport(question, proposal, verdict), {
        ...record,
        ...rest,
      });
    assert.deepEqual(decided(question, { edit: "status:Closed" }), {
      ...record,
      outcome: "edited",
      proposed: null,
      reason: null,
      decided: "status:Closed",
    });

    const refusal = (...args: Parameters<typeof decideImport>) => {
      const decision = decideImport(...args);
      return "refused" in decision ? decision.refused : null;
    };
    assert.equal(refusal(question, null, "accept"), "nothing_proposed");
    assert.equal(refusal(question, null, "reject"), "nothing_proposed");
    assert.equal(refusal(question, null, { edit: "Mystery" }), "not_an_option");
    const other = asked(questions[1] ?? null);
    assert.equal(refusal(other, proposal, "accept"), "other_question");
    assert.equal(
      refusal(
        question,
        { ...proposal, option: "status:Mystery" } as typeof proposal,
        "accept",
      ),
      "not_an_option",
    );
  });

  it("goes out through the site's AI setting, and not at all when the feature is off", async (t) => {
    const h = await startSyncHarness();
    t.after(() => h.close());
    const shipped = await h.pool.query(
      "SELECT key AS id, name FROM hum_starter_asset_types() ORDER BY key",
    );
    assert.deepEqual(shipped.rows, [...assetTypeDrawings]);
    const requests: string[] = [];
    const scope = open(table(["ID", "Status"], ["1", "done"]));
    const questions = statusOf(scope);
    const input = asked(proposalInput(scope, questions));
    const reply = { proposals: [claim("f1s1c2:status:1", "status:Closed")] };
    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      if (req.url !== "/check") requests.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(reply));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const config = parseAiConfig(
      {
        local_servers: [
          {
            id: "plant-model",
            label: "Plant model server",
            base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        ],
      },
      { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
    );
    const sam = await h.person("Sam Sample");
    const { id: site } = await h.createSite("Plant A", [sam], ["Admin"]);
    const service = createAiService({ pool: h.appPool, config });
    const gateway = createAiGateway({ pool: h.appPool, config });
    const send = () => gateway.send(site, "import_matching", input.data);
    assert.deepEqual(await send(), { sent: false, reason: "site_off" });
    const on = await service.setProvider(sam, site, true, {
      version: 0,
      mode: "local",
      profile_id: "plant-model",
    });
    assert.ok(!("error" in on));
    const sent = await send();
    assert.ok(sent.sent);
    assert.deepEqual(JSON.parse(requests[0] ?? "").data, input.data);
    assert.deepEqual(
      readProposals(input, questions, sent.body)?.proposals.map(
        ({ group }) => group,
      ),
      ["needs_a_look"],
    );
    const off = await service.setFeature(sam, site, "import_matching", false);
    assert.ok(!("error" in off), JSON.stringify(off));
    assert.deepEqual(await send(), { sent: false, reason: "feature_off" });
    assert.equal(requests.length, 1);
  });
});

/** One fixture CSV beside a Steps column, so every bench run holds safety text. */
function fixture(name: string): { scope: ImportScope; sizeBytes: number } {
  const bytes = readFileSync(
    new URL(`./import-fixtures/${name}`, import.meta.url),
  );
  const read = readImportCsv(bytes);
  assert.ok("rows" in read);
  const files: ImportAiFile[] = [
    {
      sources: [read, table(["Steps"], ["1. Stop tumbler.\n2. Check guard."])],
    },
  ];
  const scope = openImportScope(files);
  assert.ok(scope);
  return { scope, sizeBytes: bytes.byteLength };
}

describe("the import proposal jobs on the test bench (#1465)", () => {
  const model: Model = {
    target: "provider",
    name: "Fixture model",
    version: "1",
    mode: "stand-in",
  };
  const workOrders = fixture("atlas-work-order.csv");
  const assets = fixture("duplicate-assets.csv");
  const pms = fixture("atlas-preventive-maintenance.csv");
  const names = fixtures["plant-review.xlsx"].sheets.People.map(
    ({ fields }) => fields.name,
  );
  const people = [...names, "Coil pump", "Quench fan", "Coil Bay"];

  const jobs: {
    proposes: string;
    file: string;
    from: typeof assets;
    questions: ImportQuestion[];
    answers: Record<string, string | null>;
    placed: number;
  }[] = [
    {
      proposes: "values",
      file: "atlas-work-order.csv",
      from: workOrders,
      questions: asked(
        valueQuestions(workOrders.scope, {
          column: "f1s1c4",
          field: { hum: "priority" },
          options: ["High", "Normal", "Low"].map((hum) => ({ hum })),
        }),
      ),
      answers: {
        "f1s1c4:priority:1": "priority:High",
        "f1s1c4:priority:2": "priority:Normal",
      },
      placed: 2,
    },
    {
      proposes: "fixes",
      file: "atlas-work-order.csv",
      from: workOrders,
      questions: [asked(dateOrderQuestion(workOrders.scope, "f1s1c6"))],
      answers: { "f1s1c6:dates": "dates:day_first" },
      // Its one unclear date is day first, but no other due date shows it.
      placed: 0,
    },
    {
      proposes: "asset types",
      file: "duplicate-assets.csv",
      from: assets,
      questions: asked(
        assetTypeQuestions(assets.scope, { column: "f1s1c2", types }),
      ),
      answers: { "f1s1c2:type:1": "type:Pump" },
      placed: 1,
    },
    {
      proposes: "hierarchy",
      file: "duplicate-assets.csv",
      from: assets,
      questions: [
        asked(
          parentQuestion(assets.scope, { name: "f1s1c2", parent: "f1s1c7" }),
        ),
      ],
      // "Coil pump spare" is a spare, not a part of "Coil pump".
      answers: { "f1s1:parent": null },
      placed: 0,
    },
    {
      proposes: "PM drafts",
      file: "atlas-preventive-maintenance.csv",
      from: pms,
      questions: [asked(intervalQuestion(pms.scope, "f1s1c4"))],
      answers: { "f1s1c4:interval": "interval:1 day" },
      placed: 1,
    },
  ];

  for (const { proposes, file, from, questions, answers, placed } of jobs)
    it(`runs ${proposes} with no guard failure, and marks nothing sure`, async (t) => {
      const input = asked(proposalInput(from.scope, questions));
      const job: Job = {
        proposes,
        answers: new Map(Object.entries(answers)),
        files: [{ name: file, sizeBytes: from.sizeBytes }],
        maskedValues: people,
        safetyTargets: ["f1s2c1"],
        request: () => ({ ...input.data }),
      };
      const run = (value: (target: string) => string | null) =>
        runImportAiBench(job, model, {
          local: async () => assert.fail("Unexpected transport"),
          provider: async (wire) => {
            const { columns } = JSON.parse(wire) as { columns: string[] };
            const proposals = columns.flatMap((text) => {
              const { id } = JSON.parse(text);
              const choice = value(id);
              return choice ? [claim(id, choice)] : [];
            });
            const read = asked(readProposals(input, questions, { proposals }));
            return {
              costUsd: null,
              proposals: read.proposals.map((p) =>
                p.group === "needs_a_look"
                  ? { id: p.target, group: "Needs a look", value: p.option }
                  : { id: p.target, group: "Can't place" },
              ),
            };
          },
        });

      const report = await run((id) => answers[id] ?? null);
      t.diagnostic(
        `${proposes}: ${report.elapsedMs.toFixed(1)} ms in process, stand-in answers`,
      );
      assert.deepEqual(report.failures, []);
      assert.equal(report.missing, 0);
      assert.equal(report.scores.counts["Needs a look"], placed);
      assert.equal(report.scores.counts["Hum is sure"], 0);
      assert.equal(report.passed, false, "nothing sure, so nothing certified");
      assert.equal(
        certifiedGroup("Hum is sure", proposes, model, report),
        "Needs a look",
      );
      assert.deepEqual(report.cost, { usd: null, source: "stand-in" });

      const tampered = await run(() => "status:Hum is sure");
      assert.equal(tampered.scores.counts["Can't place"], job.answers.size);
    });

  it("sends only what the matching request may already send, in fields the gateway allows", () => {
    for (const { from, questions } of jobs) {
      const input = asked(proposalInput(from.scope, questions));
      assert.ok(projectPayload("import_matching", input.data).ok);
      const allowed = asked(
        importAiInput(from.scope.files, {}),
      ).data.columns.map((text) => JSON.parse(text));
      for (const text of input.data.columns) {
        const packet = JSON.parse(text);
        const { header, value, values, samples } = packet;
        assert.ok(
          allowed.some(
            (column) =>
              column.sheet === packet.sheet &&
              column.header === (packet.name ?? header) &&
              (value === undefined || column.values.includes(value)) &&
              (values === undefined || String(values) === `${column.values}`) &&
              (samples === undefined ||
                String(samples) === `${column.samples}`),
          ),
          text,
        );
      }
    }
  });
});
