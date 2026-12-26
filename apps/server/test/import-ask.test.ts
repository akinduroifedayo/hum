import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { removeRecord, updateRecord, withActor } from "@hum/db";
import type {
  ImportKind,
  ImportMapping,
  ImportPreview,
  ImportReport,
  ImportSplit,
} from "@hum/session";
import type { AiGateway } from "../src/ai.ts";
import {
  askAboutImport,
  type ImportAskAnswer,
  type ImportSummary,
  summariseImport,
} from "../src/import-ask.ts";
import {
  type ImportFact,
  type ImportOpenDecision,
  type ImportReview,
  readImportQuestion,
} from "../src/import-ask-facts.ts";
import { csv, opened, startImportAi } from "./import-ai-harness.ts";

/** Words of the files that no request may hold. */
const PRIVATE = [
  "Vexa",
  "Quillbeam",
  "vexa@example.invalid",
  "202-555-0104",
  "37.25",
  "Coil",
  "Quench",
  "Nowhere",
  "GL-",
  "P1",
  "guard",
  "steps",
  "Lockout",
  ".csv",
];

const places = csv("places.csv", "ID,Name\nL1,Coil Bay\n");
const HEADINGS = "ID,Name,Location,Parent,Vexa Quillbeam status,Lockout steps";
const machines = csv(
  "machines.csv",
  `${HEADINGS}
P1,Coil pump,Coil Bay,,vexa@example.invalid,1. Stop pump. 2. Check guard.
P2,,Coil Bay,,+1 202-555-0104,
P3,Quench fan,Nowhere Hall,,37.25,
P4,Quench collar,Coil Bay,Quench fan,,
P5,Sample valve,Coil Bay,,,
`,
);
/** The same machines later: one renamed, one with no location, one new. */
const later = csv(
  "later.csv",
  `${HEADINGS}
P1,Coil pump rebuilt,Coil Bay,,,
P5,Sample valve,Coil Bay,,,
P6,Coil guide,,,,
P7,Coil clip,Coil Bay,,,
`,
);

const placed: ImportMapping = {
  kind: "location",
  columns: [null, "name"],
  identify: 0,
};
const mapped: ImportMapping = {
  kind: "asset",
  columns: [null, "name", "location", "parent", null, null],
  identify: 0,
};
const source = (mapping: ImportMapping, more: object = {}) => ({
  sheet: null,
  header_row: 1,
  mappings: [mapping],
  ...more,
});
const first = {
  files: [
    { ...places, sources: [source(placed)] },
    { ...machines, sources: [source(mapped)] },
  ],
};
const second = {
  files: [
    {
      ...later,
      sources: [
        source(mapped, { placements: [{ row: 4, target: "left_out" }] }),
      ],
    },
  ],
};

interface Statement {
  fact: string;
  count: number;
}

const label = (fact: ImportFact) =>
  [
    ...(fact.about === "records"
      ? [fact.result, fact.state, fact.reason, fact.kind]
      : [fact.what, fact.kind, fact.header]),
    fact.count,
  ]
    .filter((part) => part !== null)
    .join(" ");

function answered(result: ImportAskAnswer | ImportSummary): ImportFact[] {
  assert.ok(
    "outcome" in result && result.outcome === "answered",
    JSON.stringify(result),
  );
  assert.equal(result.written_by, "ai");
  return result.facts;
}

const shownBy = (result: ImportAskAnswer): string[] => {
  assert.ok(
    "outcome" in result && result.outcome === "unsupported",
    JSON.stringify(result),
  );
  return result.show.map(label);
};

/** The review page's own model. Loaded by address, so the server's types don't take in the web app's. */
const page = await import(
  new URL("../../web/src/import-model.ts", import.meta.url).href
);

interface PageDraft {
  split?: ImportSplit;
  matches: { kind: ImportKind; columns: readonly string[] }[];
}

/** The page's questions about one file, as it hands them to Ask Hum. */
const openOn = (sheet: string, draft: PageDraft): ImportOpenDecision[] =>
  page
    .sourceQuestions(draft)
    .map(
      ({
        kind,
        target,
        values,
      }: {
        kind: ImportKind;
        target: number | "identify";
        values?: number;
      }): ImportOpenDecision => {
        if (target === "identify")
          return { sheet, what: "identify", kind, column: null, count: 1 };
        if (draft.split && !page.splitGroups(draft))
          return { sheet, what: "split", kind: null, column: target, count: 1 };
        if (values === undefined)
          return { sheet, what: "column", kind, column: target, count: 1 };
        const field = draft.matches.find((m) => m.kind === kind)?.columns[
          target
        ];
        return field === "installed_on"
          ? { sheet, what: "date_order", kind, column: target, count: 1 }
          : { sheet, what: "values", kind, column: target, count: values };
      },
    );

/** Decisions that can't be don't type-check. */
export const impossible: ImportOpenDecision[] = [
  // @ts-expect-error: only values can count more than one
  { sheet: "f1s1", what: "column", kind: "asset", column: 1, count: 2 },
  // @ts-expect-error: a heading row belongs to no kind
  { sheet: "f1s1", what: "header_row", kind: "asset", column: null, count: 1 },
  // @ts-expect-error: values are in a column
  { sheet: "f1s1", what: "values", kind: "asset", column: null, count: 2 },
];

describe("reading a question about an import (#1498)", () => {
  it("takes one thing asked, in words it knows", () => {
    for (const [question, asked] of [
      ["Which rows have errors?", { ask: "error", kind: null }],
      ["How many assets are new?", { ask: "new", kind: "asset" }],
      ["What will come in?", { ask: "all", kind: null }],
      ["Which records are missing something?", { ask: "missing", kind: null }],
      ["Why were records skipped?", { ask: "skipped", kind: null }],
      ["Which locations are left out?", { ask: "left_out", kind: "location" }],
      ["What is left for me to decide?", { ask: "decisions" }],
      ["What happened to row 14?", { ask: "row", row: 14 }],
    ] as const)
      assert.deepEqual(readImportQuestion(question), asked, question);
  });

  it("doesn't guess at anything else", () => {
    for (const question of [
      "",
      "Which records?",
      "Which assets are missing?",
      "Which records are not in this file?",
      "Which rows were not skipped?",
      "Is Vexa Quillbeam new?",
      "Which assets and locations are new?",
      "Which are new and which skipped?",
      "Why is row 4 skipped?",
      "What happened to rows 4 and row 5?",
      "Row 4 and row 5?",
      "Confirm the decisions",
      "What are the lockout steps?",
      `errors ${"a ".repeat(200)}`,
    ])
      assert.equal(readImportQuestion(question), null, question);
  });
});

describe("Ask Hum on the import review, and the summary (#1498)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;
  let review: ImportReview;

  const on = () => ({ pool: t.h.appPool, gateway: t.gateway });

  const ask = (
    question: string,
    over: Partial<Parameters<typeof askAboutImport>[1]> = {},
  ) =>
    askAboutImport(on(), {
      person: t.sam,
      site,
      question,
      read: async () => review,
      ...over,
    });
  const summarise = (id: string, person = t.sam) =>
    summariseImport({ ...on(), imports: t.imports }, { person, site, id });

  /** The one request the provider got: its job, and its facts. */
  const sent = () => {
    assert.equal(t.requests.length, 1);
    const { feature, data, ...rest } = JSON.parse(t.requests[0] ?? "");
    assert.equal(feature, "ask_hum");
    assert.deepEqual(rest, {});
    assert.deepEqual(Object.keys(data), ["question", "sources"]);
    return {
      question: data.question,
      facts: data.sources.map((text: string) => JSON.parse(text)),
    };
  };

  /** A provider that cites the facts it is sent, as `choose` changes them. */
  function cites(
    choose: (statements: Statement[]) => unknown = (all) => all,
    meanwhile?: () => Promise<unknown>,
  ) {
    t.reply(
      {
        get statements() {
          return choose(
            JSON.parse(t.requests.at(-1) ?? "").data.sources.map(
              (text: string) => {
                const { id, count } = JSON.parse(text);
                return { fact: id, count };
              },
            ),
          );
        },
      },
      200,
      meanwhile,
    );
  }

  async function preview(body: object): Promise<ImportPreview> {
    const result = await t.imports.preview(site, body);
    assert.ok("outcomes" in result, JSON.stringify(result));
    return result;
  }

  async function run(body: object): Promise<ImportReport> {
    const { digest } = await preview(body);
    const report = await t.imports.run(t.sam, site, {
      ...body,
      id: randomUUID(),
      digest,
    });
    assert.ok("outcomes" in report, JSON.stringify(report));
    return report;
  }

  const setRoles = (roles: string[] | null) =>
    withActor(t.h.pool, t.h.admin, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, t.sam],
      );
      const id = rows[0]?.id ?? "";
      return roles
        ? updateRecord(tx, "site_member", id, { roles })
        : removeRecord(tx, "site_member", id);
    });

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    cites();
    review = {
      uploads: [
        await opened(places, { header_row: 1, kinds: ["location"] }),
        await opened(machines, { header_row: 1, kinds: ["asset"] }),
      ],
      open: [
        {
          sheet: "f1s1",
          what: "identify",
          kind: "location",
          column: null,
          count: 1,
        },
        { sheet: "f2s1", what: "column", kind: "asset", column: 2, count: 1 },
        { sheet: "f2s1", what: "column", kind: "asset", column: 4, count: 1 },
        { sheet: "f2s1", what: "values", kind: "asset", column: 5, count: 3 },
      ],
      preview: await preview(first),
    };
  });

  it("sends counts alone for a question about errors, and links them to rows itself", async () => {
    const facts = answered(await ask("Which rows have errors, and why?"));
    assert.deepEqual(sent(), {
      question: "import_review.error",
      facts: [
        { count: 3, required: true },
        { state: "blocked", count: 1, required: false },
        { state: "missing", count: 2, required: false },
        { kind: "asset", count: 3, required: false },
        { reason: "parent_error", count: 1, required: false },
        { reason: "name_missing", count: 1, required: false },
        { reason: "unknown", count: 1, required: false },
      ].map(({ count, required, ...rest }, at) => ({
        id: `n${at + 1}`,
        about: "records",
        result: "error",
        ...rest,
        count,
        required,
        needs_person: true,
      })),
    });
    const rowsOf = (fact?: ImportFact) =>
      fact?.about === "records" ? fact.links.flatMap(({ rows }) => rows) : [];
    const at = (row: number) => ({ source: "machines.csv", row });
    assert.deepEqual(rowsOf(facts[0]), [at(3), at(4), at(5)]);
    assert.deepEqual(rowsOf(facts[1]), [at(5)]);
    assert.deepEqual(rowsOf(facts[5]), [at(3)]);
    for (const fact of facts)
      if (fact.about === "records")
        for (const { position, rows } of fact.links)
          assert.deepEqual(
            review.preview?.outcomes[position]?.origins,
            rows,
            fact.id,
          );
  });

  it("doesn't answer for a kind when some records have none", async () => {
    const mixed = csv(
      "mixed.csv",
      "Kind,Name\nPlace,Coil Bay\nPlace,Resin Annex\nDial,Fan dial\n",
    );
    const choices = [
      { value: "Place", kind: "location" },
      { value: "Dial", kind: "left_out" },
    ];
    const split = source(
      { kind: "location", columns: [null, "name"], identify: 1 },
      { split: { column: 0, choices } },
    );
    review = {
      ...review,
      preview: await preview({ files: [{ ...mixed, sources: [split] }] }),
    };
    for (const [question, shown] of [
      ["Which assets are left out?", ["left_out 1"]],
      ["Which locations are left out?", ["left_out 1"]],
      ["How many assets come in?", ["new 2", "left_out 1"]],
    ] as const)
      assert.deepEqual(shownBy(await ask(question)), shown, question);
    assert.deepEqual(t.requests, []);
    // Every new record has a kind, so Hum knows.
    assert.deepEqual(
      answered(await ask("How many assets are new?")).map(label),
      ["new asset 0"],
    );

    // The older one-file request names no kind on any record.
    t.requests.length = 0;
    review = {
      ...review,
      preview: await preview({ ...places, mapping: placed }),
    };
    assert.deepEqual(shownBy(await ask("Which locations are new?")), ["new 1"]);
    assert.deepEqual(t.requests, []);
  });

  it("counts open decisions as the review page does", async () => {
    const upload = csv(
      "pumps.csv",
      `ID,Name,Location,Installed on,Lockout steps
P1,Coil pump,Coil Bay,03/04/2026,1. Stop pump. 2. Check guard.
P2,Quench fan,Resin Annex,17/04/2026,
P3,Quench collar,Glintkiln Hall,,
`,
    );
    const pumps = await opened(upload, { header_row: 1, kinds: ["asset"] });
    const [item] = pumps.sources;
    assert.ok(item);
    const draft: PageDraft = {
      ...page.draftOf({ source: item, upload }, 1),
      matches: [
        {
          kind: "asset",
          columns: ["left_out", "name", "location", "installed_on", ""],
          identify: undefined,
          rules: [
            { column: 2, matches: [{ from: "Coil Bay", to: "Coil Bay" }] },
          ],
        },
      ],
    };
    const left = page.questionCount(page.sourceQuestions(draft));
    assert.equal(left, 5);
    review = {
      uploads: [pumps],
      open: openOn("f1s1", draft),
      preview: null,
    };
    const facts = answered(await ask("What is left for me to decide?"));
    assert.equal(facts[0]?.count, left);
    assert.deepEqual(facts.map(label), [
      "all 5",
      "identify asset 1",
      "values asset location 2",
      "date_order asset installed on 1",
      "by_hand 1",
    ]);
    assert.deepEqual(facts[0]?.links, review.open);
    const unfinished: PageDraft = {
      ...draft,
      split: { column: 1, choices: [{ value: "Coil pump", kind: "asset" }] },
    };
    assert.deepEqual(openOn("f1s1", unfinished), [
      { sheet: "f1s1", what: "split", kind: null, column: 1, count: 1 },
    ]);
    assert.deepEqual(facts[4]?.links, [
      { sheet: "f1s1", what: "column", kind: "asset", column: 4, count: 1 },
    ]);
    for (const text of [...PRIVATE, "Resin", "Glintkiln", "2026", "f1s1"])
      assert.ok(!t.requests[0]?.includes(text), text);
  });

  it("shows a row's own result and sends nothing about it", async () => {
    const result = await ask("What happened to row 2?");
    assert.deepEqual(shownBy(result), ["new location 1", "new asset 1"]);
    assert.ok("show" in result);
    assert.deepEqual(
      result.show.map(
        (fact) => fact.about === "records" && fact.links[0]?.rows,
      ),
      [
        [{ source: "places.csv", row: 2 }],
        [{ source: "machines.csv", row: 2 }],
      ],
    );
    assert.deepEqual(shownBy(await ask("What happened to row 5?")), [
      "error blocked parent_error asset 1",
    ]);
    assert.deepEqual(t.requests, []);
  });

  it("asks about open decisions with masked headings only, and keeps procedures back", async () => {
    const facts = answered(await ask("What is left for me to decide?"));
    assert.deepEqual(facts.map(label), [
      "all 6",
      "identify location 1",
      "column asset location 1",
      "column asset [masked] status 1",
      "by_hand 3",
    ]);
    assert.deepEqual(facts[4]?.links, review.open.slice(3));
    assert.deepEqual(sent().facts.slice(3), [
      {
        id: "n4",
        about: "decisions",
        what: "column",
        kind: "asset",
        header: "[masked] status",
        count: 1,
        required: false,
        needs_person: true,
      },
      {
        id: "n5",
        about: "decisions",
        what: "by_hand",
        count: 3,
        required: true,
        needs_person: true,
      },
    ]);
  });

  it("counts what is open on a sheet Hum can't read yet, and on a mapped one", async () => {
    const [upload, other] = review.uploads;
    assert.ok(upload && other);
    review = {
      ...review,
      uploads: [
        { ...upload, choices: [{ header_row: null }] },
        {
          ...other,
          choices: [{ header_row: 1, mapped: { mappings: [mapped] } }],
        },
        { ...upload, choices: [{ header_row: null }] },
        { ...other, choices: [{ header_row: 1 }] },
      ],
      open: [
        {
          sheet: "f1s1",
          what: "header_row",
          kind: null,
          column: null,
          count: 1,
        },
        { sheet: "f2s1", what: "values", kind: "asset", column: 2, count: 2 },
        {
          sheet: "f3s1",
          what: "unreadable",
          kind: null,
          column: null,
          count: 1,
        },
        { sheet: "f4s1", what: "kind", kind: null, column: null, count: 1 },
        { sheet: "f4s1", what: "split", kind: null, column: 1, count: 1 },
      ],
    };
    const facts = answered(await ask("What is left for me to decide?"));
    assert.deepEqual(facts.map(label), [
      "all 6",
      "header_row 1",
      "values asset location 2",
      "unreadable 1",
      "kind 1",
      "split name 1",
    ]);
    review = { ...review, open: [] };
    assert.deepEqual(
      answered(await ask("What is left for me to decide?")).map(label),
      ["all 0"],
    );
  });

  it("never sends the question, a cell, a name or a masked word", async () => {
    const questions = [
      "What will come in?",
      "Which rows have errors?",
      "Which assets are missing something?",
      "What is left for me to decide?",
    ];
    for (const question of questions) answered(await ask(question));
    const { id } = await run(first);
    answered(await summarise(id));
    assert.equal(t.requests.length, questions.length + 1);
    for (const request of t.requests)
      for (const text of [...PRIVATE, ...questions, id, site])
        assert.ok(!request.includes(text), `${text} in ${request}`);
  });

  it("answers zero as a count, and says when it has no support", async () => {
    assert.deepEqual(answered(await ask("What was skipped?")).map(label), [
      "skipped 0",
    ]);
    assert.equal(t.requests.length, 1);
    for (const question of [
      "Who is Vexa Quillbeam?",
      "Which records are not in this file?",
      "What happened to row 99?",
    ])
      assert.deepEqual(await ask(question), {
        outcome: "unsupported",
        show: [],
      });
    review = { ...review, preview: null };
    assert.deepEqual(await ask("What will come in?"), {
      outcome: "unsupported",
      show: [],
    });
    assert.equal(t.requests.length, 1);
  });

  it("points at the nearest count when the AI finds no support", async () => {
    cites(() => []);
    const result = await ask("Which rows have errors?");
    assert.ok("outcome" in result && result.outcome === "unsupported");
    assert.deepEqual(result.show.map(label), ["error 3"]);
  });

  it("refuses a reply that claims anything Hum didn't count", async () => {
    const bad: [string, (all: Statement[]) => unknown][] = [
      ["another count", ([a, ...rest]) => [{ ...a, count: 4 }, ...rest]],
      ["an unknown fact", (all) => [...all, { fact: "n99", count: 1 }]],
      ["a fact twice", (all) => [...all, all[0]]],
      ["the total left out", (all) => all.slice(1)],
      ["advice", (all) => all.map((s) => ({ ...s, text: "Skip row 3." }))],
      ["a value", (all) => [...all, { fact: "n1", value: "Coil Bay" }]],
      ["a count as text", ([a]) => [{ fact: a?.fact, count: "3" }]],
      ["no list", () => "all fine"],
      ["null", () => [null]],
    ];
    const { id } = await run(first);
    for (const [what, choose] of bad) {
      cites(choose);
      for (const result of [
        await ask("Which rows have errors?"),
        await summarise(id),
      ])
        assert.deepEqual(
          result,
          { outcome: "try_again", why: "unreadable_reply" },
          what,
        );
    }
    for (const body of ["not JSON", { statements: [], decisions: [] }, []]) {
      t.reply(body);
      assert.deepEqual(await ask("Which rows have errors?"), {
        outcome: "try_again",
        why: "unreadable_reply",
      });
    }
  });

  it("sums up what came in, what didn't and what needs a person", async () => {
    const one = await run(first);
    assert.deepEqual(answered(await summarise(one.id)).map(label), [
      "new 3",
      "new location 1",
      "new asset 2",
      "error 3",
      "error blocked 1",
      "error missing 2",
      "error asset 3",
      "error parent_error 1",
      "error name_missing 1",
      "error unknown 1",
    ]);
    const two = await run(second);
    t.requests.length = 0;
    const facts = answered(await summarise(two.id));
    assert.deepEqual(facts.map(label), [
      "new 1",
      "no_change 1",
      "skipped 1",
      "skipped differs 1",
      "left_out 1",
    ]);
    assert.equal(sent().question, "import_summary");
    assert.deepEqual(facts.filter((f) => f.needs_person).map(label), [
      "skipped 1",
      "skipped differs 1",
    ]);
    const [came] = facts;
    assert.ok(came?.about === "records");
    const [link] = came.links;
    assert.equal(
      link?.record_id,
      two.outcomes[link?.position ?? -1]?.record_id,
    );
    assert.deepEqual(link?.rows, [{ source: "later.csv", row: 5 }]);
    // The first import's own summary still stands after the second.
    answered(await summarise(one.id));
  });

  it("needs every total in a summary, and lets the AI drop the detail", async () => {
    const { id } = await run(first);
    cites((all) => [all[5], all[0], all[3], all[4]]);
    assert.deepEqual(answered(await summarise(id)).map(label), [
      "error missing 2",
      "new 3",
      "error 3",
      "error blocked 1",
    ]);
    for (const left of [0, 3, 4, 5]) {
      cites((all) => all.filter((_, at) => at !== left));
      assert.deepEqual(await summarise(id), {
        outcome: "try_again",
        why: "unreadable_reply",
      });
    }
  });

  it("drops an answer about a review or an import that changed meanwhile", async () => {
    const renamed = csv("machines.csv", `${HEADINGS}\nP9,Coil hood,,,,\n`);
    const changes: (() => Promise<unknown>)[] = [
      async () => {
        review = { ...review, preview: await preview(second) };
      },
      async () => {
        const upload = await opened(renamed, { header_row: 1 });
        review = { ...review, uploads: [upload] };
      },
      // In place, so comparing the same object with itself isn't enough.
      async () => {
        const row = review.uploads[0]?.sources[0]?.rows[1];
        assert.ok(row);
        row.cells[1] = "Resin Annex";
      },
    ];
    for (const change of changes) {
      cites(undefined, change);
      assert.deepEqual(await ask("Which rows have errors?"), {
        outcome: "changed",
      });
    }
    cites();
    assert.deepEqual(
      await ask("Which rows have errors?", { read: async () => null }),
      {
        outcome: "changed",
      },
    );

    const { id } = await run({
      files: [{ ...places, sources: [source(placed)] }],
    });
    const plan = await t.imports.undoPlan(site, id);
    assert.ok(plan?.state === "ready");
    cites(undefined, () =>
      t.imports.undo(t.sam, site, id, { digest: plan.digest }),
    );
    assert.deepEqual(await summarise(id), { outcome: "changed" });
    const asked = t.requests.length;
    assert.deepEqual(await summarise(id), { outcome: "undone" });
    assert.equal(t.requests.length, asked);
  });

  it("answers no one who may not import there, before or after it asks", async () => {
    const { id } = await run(first);
    const both = async (person?: string) => [
      await ask("Which rows have errors?", person ? { person } : {}),
      await summarise(id, person),
    ];
    const unread = async () => assert.fail("the review was read");
    const planner = await t.h.person("Pia Planner");
    await t.h.createSite("Other Plant", [planner], ["Planner"]);
    assert.deepEqual(
      await both(planner),
      Array(2).fill({ error: "not_found" }),
    );
    await setRoles(["Planner"]);
    assert.deepEqual(await both(), Array(2).fill({ error: "role_refused" }));
    assert.deepEqual(await ask("Which rows have errors?", { read: unread }), {
      error: "role_refused",
    });
    assert.equal(t.requests.length, 0);

    for (const [roles, error] of [
      [["Viewer"], "role_refused"],
      [null, "not_found"],
    ] as const) {
      await setRoles(["Admin"]);
      cites(undefined, () => setRoles(roles && [...roles]));
      const job = roles ? ask("Which rows have errors?") : summarise(id);
      assert.deepEqual(await job, { error });
    }
    assert.equal(t.requests.length, 2);
  });

  it("is off with AI, Ask Hum or import matching off, also while it waits", async () => {
    const { id } = await run(first);
    for (const feature of ["ask_hum", "import_matching"] as const) {
      await t.ai.setFeature(t.sam, site, feature, false);
      assert.deepEqual(await ask("Which rows have errors?"), {
        outcome: "ai_off",
      });
      assert.deepEqual(await summarise(id), { outcome: "ai_off" });
      await t.ai.setFeature(t.sam, site, feature, true);
    }
    assert.equal(t.requests.length, 0);
    for (const feature of ["ask_hum", "import_matching"] as const) {
      // The gateway holds the switch until the provider answers.
      const gateway: AiGateway = {
        ...t.gateway,
        async send(...request) {
          const answer = await t.gateway.send(...request);
          await t.ai.setFeature(t.sam, site, feature, false);
          return answer;
        },
      };
      assert.deepEqual(
        await summariseImport(
          { ...on(), gateway, imports: t.imports },
          { person: t.sam, site, id },
        ),
        { outcome: "ai_off" },
      );
      await t.ai.setFeature(t.sam, site, feature, true);
    }
    const view = await t.ai.view(t.sam, site);
    assert.ok(!("error" in view));
    await t.ai.setProvider(t.sam, site, true, {
      version: view.version,
      mode: "off",
    });
    assert.deepEqual(await ask("What will come in?"), { outcome: "ai_off" });
    assert.equal(t.requests.length, 2);
    assert.equal((await t.imports.report(site, id))?.counts.error, 3);
  });

  it("says how a provider failed", async () => {
    const why = async (
      over: Parameters<typeof ask>[1] = {},
      limitMs = 5000,
    ) => {
      const result = await askAboutImport(
        { ...on(), limitMs },
        {
          person: t.sam,
          site,
          question: "Which rows have errors?",
          read: async () => review,
          ...over,
        },
      );
      assert.ok("outcome" in result && result.outcome === "try_again");
      return result.why;
    };
    t.reply({ statements: [] }, 500);
    assert.equal(await why(), "bad_status");
    // These answer after Hum gave up, when a later test may have cleared the requests.
    const late = (first: () => Promise<unknown>) =>
      t.reply({ statements: [] }, 200, first);
    const slow = () => new Promise((done) => setTimeout(done, 600));
    late(slow);
    assert.equal(await why({}, 200), "timed_out");
    const left = new AbortController();
    late(async () => {
      left.abort();
      await slow();
    });
    assert.equal(await why({ signal: left.signal }), "cancelled");
  });

  it("refuses a review that doesn't hold together", async () => {
    const [upload] = review.uploads;
    assert.ok(upload && review.preview);
    const counts = { ...review.preview.counts, error: 0 };
    const good = review.open[1];
    const leftOut = {
      ...review,
      uploads: [
        { ...upload, choices: [{ header_row: 1, left_out: true }] },
        ...review.uploads.slice(1),
      ],
    };
    const lists: unknown[] = [
      null,
      [null],
      [good, good],
      [{ ...good, sheet: "f9s1" }],
      [{ ...good, sheet: "f1s1", column: 1 }],
      [{ ...good, column: 6 }],
      [{ ...good, column: -1 }],
      [{ ...good, column: null }],
      [{ ...good, kind: null }],
      [{ ...good, kind: "vehicle" }],
      [{ ...good, count: 2 }],
      [{ ...good, what: "toString" }],
      [{ ...good, what: "identify" }],
      [{ ...good, what: "split" }],
      ...[0, -1, 1.5, "2"].map((count) => [{ ...good, what: "values", count }]),
    ];
    const cases: [string, ImportReview][] = [
      [
        "Which rows have errors?",
        { ...review, preview: { ...review.preview, counts } },
      ],
      ...[
        { ...upload, choices: [] },
        { ...upload, choices: [{ header_row: 0 }] },
      ].map((bad): [string, ImportReview] => [
        "What is left for me to decide?",
        { ...review, uploads: [bad], open: [] },
      ]),
      ...lists.map((open): [string, ImportReview] => [
        "What is left for me to decide?",
        { ...leftOut, open: open as ImportOpenDecision[] },
      ]),
    ];
    for (const [question, bad] of cases) {
      review = bad;
      assert.deepEqual(await ask(question), { error: "bad_request" });
    }
    assert.equal(t.requests.length, 0);
  });

  it("changes nothing in Hum", async () => {
    const { id } = await run(first);
    const written = async () =>
      (
        await t.h.pool.query(`SELECT
          (SELECT count(*) FROM asset) AS assets,
          (SELECT count(*) FROM location) AS locations,
          (SELECT count(*) FROM import_batch_row) AS rows,
          (SELECT count(*) FROM audit_entry) AS audit`)
      ).rows[0];
    const before = await written();
    const kept = structuredClone(review);
    answered(await ask("What is left for me to decide?"));
    answered(await summarise(id));
    assert.deepEqual(await written(), before);
    assert.deepEqual(review, kept);
  });
});
