import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { after, before, beforeEach, describe, it } from "node:test";
import { removeRecord, updateRecord, withActor } from "@hum/db";
import type {
  ImportFact,
  ImportKind,
  ImportMapping,
  ImportOpenDecision,
  ImportPreview,
  ImportReport,
  ImportSplit,
} from "@hum/session";
import {
  type AiGateway,
  createAiGateway,
  NO_AI,
  parseAiConfig,
} from "../src/ai.ts";
import {
  askAboutImport,
  type ImportAskAnswer,
  summariseImport,
} from "../src/import-ask.ts";
import {
  type ImportReview,
  readImportQuestion,
} from "../src/import-ask-facts.ts";
import {
  csv,
  disclosureAt,
  NO_DISCLOSURE,
  opened,
  startImportAi,
} from "./import-ai-harness.ts";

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

/** The same files, said to be from the system `before` came from, or from a new one. */
const from = (
  body: { files: { file_name: string; file: string; sources: object[] }[] },
  before: ImportReport | null,
  files: Record<string, string> = {},
) => ({
  files: body.files.map((file) => ({
    ...file,
    sources: file.sources.map((each) => ({
      ...each,
      ...(before
        ? {
            continues: before.id,
            continues_file: files[file.file_name] ?? file.file_name,
          }
        : { continues: null, system: "a" }),
    })),
  })),
});
/** `second`, as a later export of the machines in `before`. */
const next = (before: ImportReport) =>
  from(second, before, { "later.csv": "machines.csv" });

const label = (fact: ImportFact) =>
  [
    ...(fact.about === "records"
      ? [fact.result, fact.state, fact.reason, fact.kind]
      : [fact.what]),
    fact.count,
  ]
    .filter((part) => part !== null)
    .join(" ");

function answered(result: ImportAskAnswer): ImportFact[] {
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
      ["Why is row 4 skipped?", { ask: "row", row: 4 }],
      ["What's new?", { ask: "new", kind: null }],
      ["What’s new in this import?", { ask: "new", kind: null }],
      ["Is anything new?", { ask: "new", kind: null }],
      ["Which of the assets are new?", { ask: "new", kind: "asset" }],
      ["List the errors", { ask: "error", kind: null }],
      ["Did anything fail?", { ask: "error", kind: null }],
      ["Which rows will fail?", { ask: "error", kind: null }],
      ["What is left out of the import?", { ask: "left_out", kind: null }],
      ["What is left to decide?", { ask: "decisions" }],
      ["Which decisions are left?", { ask: "decisions" }],
      ["What do I need to decide?", { ask: "decisions" }],
      [
        "Which are new and which skipped?",
        { ask: "several", about: ["new", "skipped"] },
      ],
      [
        "Which assets and locations are new?",
        { ask: "several", about: ["new"] },
      ],
      [
        "Which assets need decisions?",
        { ask: "several", about: ["decisions"] },
      ],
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
      "What happened to rows 4 and row 5?",
      "Row 4 and row 5?",
      "Confirm the decisions",
      "Decide",
      "Decide the new assets",
      "Import the new assets",
      "When I import, what is new?",
      "Skip the errors",
      "Which records need a new location?",
      "Which rows have new locations?",
      "Which errors need a location?",
      "Which assets have no errors?",
      "What will not come in?",
      "What won't come in?",
      "Which records have not changed?",
      "Is anything missing?",
      "What is left?",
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

  const ask = async (
    question: string,
    over: Partial<Parameters<typeof askAboutImport>[1]> = {},
  ) =>
    askAboutImport(on(), {
      person: t.sam,
      site,
      disclosure: await t.told(site),
      question,
      read: async () => review,
      ...over,
    });
  const summarise = async (id: string, person = t.sam) =>
    summariseImport(
      { ...on(), imports: t.imports },
      { person, site, disclosure: await t.told(site), id },
    );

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

  /** A provider that chooses every fact it is offered, as `choose` changes them. */
  function chooses(
    choose: (ids: string[]) => unknown = (ids) => ids,
    meanwhile?: () => Promise<unknown>,
  ) {
    t.reply(
      {
        get facts() {
          return choose(
            JSON.parse(t.requests.at(-1) ?? "").data.sources.map(
              (text: string) => JSON.parse(text).id,
            ),
          );
        },
      },
      200,
      meanwhile,
    );
  }

  async function preview(body: object): Promise<ImportPreview> {
    const result = await t.imports.preview(t.sam, site, body);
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

  /** Renames an asset in Hum, as a person does. */
  const rename = (from: string, to: string) =>
    withActor(t.h.pool, t.sam, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM asset WHERE site_id = $1 AND name = $2",
        [site, from],
      );
      await updateRecord(tx, "asset", rows[0]?.id ?? "", { name: to });
    });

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

  /** Stores the switch either way, so no test leans on what a missing one means. */
  async function switchTo(
    feature: "ask_hum" | "import_matching",
    value: boolean,
  ) {
    for (const each of [!value, value]) {
      const saved = await t.ai.setFeature(t.sam, site, feature, each);
      assert.ok(!("error" in saved), JSON.stringify(saved));
    }
  }

  async function siteAiOff() {
    const view = await t.ai.view(t.sam, site);
    assert.ok(!("error" in view));
    const saved = await t.ai.setProvider(t.sam, site, true, {
      version: view.version,
      mode: "off",
    });
    assert.ok(!("error" in saved), JSON.stringify(saved));
  }

  const removeSite = () =>
    withActor(t.h.pool, t.h.admin, (tx) => removeRecord(tx, "site", site));

  /** Each look is a database round trip, never a sleep. */
  async function waitingForLock(key: string, mode: string) {
    for (let looks = 0; looks < 5000; looks++) {
      if (await locks(false, key, mode)) return;
    }
    assert.fail("no change is waiting");
  }
  /** How many hold the site's AI settings, or wait for them. */
  const locks = async (
    granted: boolean,
    key = `ai_setting:${site}`,
    mode?: string,
  ): Promise<number> => {
    const { rows } = await t.h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_locks
       WHERE locktype = 'advisory' AND granted = $1
         AND objsubid = 1
         AND ((classid::bigint << 32) | objid::bigint) = hashtextextended($2, 0)
         AND ($3::text IS NULL OR mode = $3)
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      [granted, key, mode ?? null],
    );
    return rows[0]?.n ?? 0;
  };
  /** What a test does while the provider has its request; the provider then answers whatever came of it. */
  function whileAnswering(act: () => Promise<unknown>) {
    let acted: Promise<unknown> | undefined;
    chooses(undefined, async () => {
      acted = act();
      await acted.catch(() => {});
    });
    /** Fails the test with what went wrong there. */
    return async () => {
      assert.ok(acted, "the provider was asked");
      await acted;
    };
  }

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite({ matching: false });
    await switchTo("ask_hum", true);
    await switchTo("import_matching", true);
    chooses();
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

  it("sends category names for a question about errors, and adds the counts and rows itself", async () => {
    const facts = answered(await ask("Which rows have errors, and why?"));
    assert.deepEqual(facts.map(label), [
      "error 3",
      "error blocked 1",
      "error missing 2",
      "error asset 3",
      "error parent_error 1",
      "error name_missing 1",
      "error unknown 1",
    ]);
    const { question, facts: offered } = sent();
    assert.equal(question, "import_review.error");
    assert.deepEqual(offered.slice(0, 5), [
      { id: "error", about: "records", result: "error", required: true },
      {
        id: "error.blocked",
        about: "records",
        result: "error",
        state: "blocked",
        required: true,
      },
      {
        id: "error.missing",
        about: "records",
        result: "error",
        state: "missing",
        required: true,
      },
      {
        id: "error.location",
        about: "records",
        result: "error",
        kind: "location",
        required: false,
      },
      {
        id: "error.asset",
        about: "records",
        result: "error",
        kind: "asset",
        required: false,
      },
    ]);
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

  it("sends the same bytes whatever the files, the review and the report hold", async () => {
    const plain = {
      ...review,
      uploads: [await opened(places, { header_row: 1, kinds: ["location"] })],
      open: [],
      preview: await preview({
        files: [{ ...places, sources: [source(placed)] }],
      }),
    };
    const crowded = review;
    const questions = [
      "What will come in?",
      "How many assets come in?",
      "Which records are new?",
      "What has no change?",
      "What was skipped?",
      "What was left out?",
      "Which rows have errors?",
      "Which locations have errors?",
      "Which records are blocked?",
      "Which records are missing something?",
      "What is left for me to decide?",
    ];
    /** What the provider got for each question, read off the wire. */
    const bodies = async (held: ImportReview) => {
      review = held;
      t.requests.length = 0;
      for (const question of questions) await ask(question);
      return [...t.requests];
    };
    const one = await bodies(plain);
    const other = await bodies(crowded);
    assert.equal(one.length, questions.length);
    const small = await run({
      files: [{ ...places, sources: [source(placed)] }],
    });
    const large = await run(from(first, null));
    assert.notDeepEqual(small.counts, large.counts);
    for (const [{ id }, sent] of [
      [small, one],
      [large, other],
    ] as const) {
      t.requests.length = 0;
      await summarise(id);
      sent.push(...t.requests);
    }
    assert.equal(one.length, questions.length + 1);
    for (const [at, body] of one.entries())
      assert.equal(other[at], body, questions[at] ?? "the summary");
    assert.equal(other.length, one.length);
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
      "by_hand 1",
      "identify 1",
      "date_order 1",
      "values 2",
    ]);
    assert.deepEqual(facts[0]?.links, review.open);
    const unfinished: PageDraft = {
      ...draft,
      split: { column: 1, choices: [{ value: "Coil pump", kind: "asset" }] },
    };
    assert.deepEqual(openOn("f1s1", unfinished), [
      { sheet: "f1s1", what: "split", kind: null, column: 1, count: 1 },
    ]);
    assert.deepEqual(facts[1]?.links, [
      { sheet: "f1s1", what: "column", kind: "asset", column: 4, count: 1 },
    ]);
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

  it("keeps what is open on a column the AI never sees by hand, whatever its type", async () => {
    const facts = answered(await ask("What is left for me to decide?"));
    assert.deepEqual(facts.map(label), [
      "all 6",
      "by_hand 4",
      "identify 1",
      "column 1",
    ]);
    // The status heading isn't on #1486's list, and the other is a procedure.
    assert.deepEqual(facts[1]?.links, review.open.slice(2));
    assert.deepEqual(
      sent().facts,
      [
        "all",
        "by_hand",
        "header_row",
        "matches",
        "kind",
        "split",
        "source",
        "same_ids",
        "identify",
        "column",
        "date_order",
        "values",
        "bin",
        "unit",
        "blanks",
        "meter_kind",
        "people",
        "types",
        "parents",
      ].map((what) => ({
        id: `decisions.${what}`,
        about: "decisions",
        what,
        required: what === "all" || what === "by_hand",
      })),
    );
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
          what: "matches",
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
      "matches 1",
      "kind 1",
      "split 1",
      "values 2",
    ]);
    review = { ...review, open: [] };
    assert.deepEqual(
      answered(await ask("What is left for me to decide?")).map(label),
      ["all 0"],
    );
  });

  it("counts what is open on a sheet kept by hand as by hand, since none of it is sent", async () => {
    const [locationsFile, assetsFile] = review.uploads;
    assert.ok(locationsFile && assetsFile);
    review = {
      ...review,
      uploads: [
        locationsFile,
        { ...assetsFile, choices: [{ header_row: 1, by_hand: true }] },
      ],
    };
    const facts = answered(await ask("What is left for me to decide?"));
    assert.deepEqual(facts.map(label), ["all 6", "by_hand 5", "identify 1"]);
  });

  it("never sends a word typed or read, a count, a row or an id", async () => {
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
    const headings = HEADINGS.split(",").filter((text) => text !== "ID");
    for (const request of t.requests) {
      assert.doesNotMatch(request, /\d/);
      for (const text of [...PRIVATE, ...headings, ...questions, id, site])
        assert.ok(!request.includes(text), `${text} in ${request}`);
      for (const text of JSON.parse(request).data.sources)
        assert.deepEqual(
          Object.keys(JSON.parse(text)).filter(
            (key) =>
              ![
                "id",
                "about",
                "result",
                "state",
                "reason",
                "kind",
                "what",
                "required",
              ].includes(key),
          ),
          [],
        );
    }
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

  it("shows the totals when the AI finds no support", async () => {
    const { id } = await run(first);
    chooses(() => []);
    for (const [result, shown] of [
      [
        await ask("Which rows have errors?"),
        ["error 3", "error blocked 1", "error missing 2"],
      ],
      [
        await summarise(id),
        ["new 3", "error 3", "error blocked 1", "error missing 2"],
      ],
    ] as const)
      assert.deepEqual(shownBy(result), shown);
  });

  it("refuses a reply that is anything but a choice of the ids sent", async () => {
    const { id } = await run(first);
    const bad: [string, (ids: string[]) => unknown][] = [
      ["an unknown fact", (ids) => [...ids, "error.asset.P1"]],
      ["only an unknown fact", () => ["n1"]],
      ["a fact twice", (ids) => [...ids, ids[0]]],
      [
        "a fact twice in place of another",
        (ids) => [ids[0], ...ids.slice(0, -1)],
      ],
      ["the total left out", (ids) => ids.slice(1)],
      ["a count", (ids) => ids.map((fact) => ({ fact, count: 3 }))],
      ["advice", (ids) => [...ids, "Skip row 3."]],
      ["a number", (ids) => [...ids, 0]],
      ["null", () => [null]],
      ["a nested list", (ids) => [ids]],
      ["text", (ids) => ids.join()],
      ["no list", () => ({})],
    ];
    const refused = async (what: string) => {
      for (const result of [
        await ask("Which rows have errors?"),
        await summarise(id),
      ])
        assert.deepEqual(
          result,
          { outcome: "try_again", why: "unreadable_reply" },
          what,
        );
    };
    for (const [what, choose] of bad) {
      chooses(choose);
      await refused(what);
    }
    for (const body of [
      "not JSON",
      "",
      null,
      [],
      {},
      ["error"],
      { facts: [], count: 0 },
      { facts: [], decisions: [] },
      { statements: [] },
    ]) {
      t.reply(body);
      await refused(JSON.stringify(body));
    }
  });

  it("sums up what came in, what didn't and what needs a person", async () => {
    const one = await run(first);
    assert.deepEqual(answered(await summarise(one.id)).map(label), [
      "new 3",
      "error 3",
      "error blocked 1",
      "error missing 2",
      "new location 1",
      "new asset 2",
      "error asset 3",
      "error parent_error 1",
      "error name_missing 1",
      "error unknown 1",
    ]);
    // Sam renames P1 in Hum, so the file's own new name for it stays out.
    await rename("Coil pump", "Coil pump, west");
    const two = await run(next(one));
    t.requests.length = 0;
    const facts = answered(await summarise(two.id));
    assert.deepEqual(facts.map(label), [
      "new 1",
      "no_change 1",
      "skipped 1",
      "left_out 1",
      "new asset 1",
      "no_change asset 1",
      "skipped asset 1",
      "skipped edited 1",
      "left_out asset 1",
    ]);
    assert.equal(sent().question, "import_summary");
    assert.deepEqual(facts.filter((f) => f.needs_person).map(label), [
      "skipped 1",
      "skipped asset 1",
      "skipped edited 1",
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

  it("needs every total, and says what else the AI left out", async () => {
    const { id } = await run(first);
    const totals = [
      "new",
      "new.person",
      "new.pm",
      "refreshed",
      "no_change",
      "skipped",
      "left_out",
      "error",
      "error.blocked",
      "error.missing",
    ];
    chooses(() => ["error.unknown", ...totals]);
    const result = await summarise(id);
    // The totals first, without those that are zero.
    assert.deepEqual(answered(result).map(label), [
      "new 3",
      "error 3",
      "error blocked 1",
      "error missing 2",
      "error unknown 1",
    ]);
    assert.ok("not_chosen" in result);
    assert.deepEqual(result.not_chosen.map(label), [
      "new location 1",
      "new asset 2",
      "error asset 3",
      "error parent_error 1",
      "error name_missing 1",
    ]);
    for (const left of totals) {
      chooses(() => totals.filter((each) => each !== left));
      assert.deepEqual(
        await summarise(id),
        { outcome: "try_again", why: "unreadable_reply" },
        left,
      );
    }
    chooses(() => ["decisions.all"]);
    assert.deepEqual(await ask("What is left for me to decide?"), {
      outcome: "try_again",
      why: "unreadable_reply",
    });
  });

  it("counts for no kind in a summary that has records without one", async () => {
    const mixed = csv(
      "mixed.csv",
      "Kind,Name\nPlace,Resin Annex\nDial,Fan dial\n",
    );
    const split = {
      column: 0,
      choices: [
        { value: "Place", kind: "location" },
        { value: "Dial", kind: "left_out" },
      ],
    };
    const { id } = await run({
      files: [
        {
          ...mixed,
          sources: [
            source(
              { kind: "location", columns: [null, "name"], identify: 1 },
              { split },
            ),
          ],
        },
      ],
    });
    const result = await summarise(id);
    assert.deepEqual(answered(result).map(label), [
      "new 1",
      "left_out 1",
      "new location 1",
    ]);
    assert.ok("not_chosen" in result);
    assert.deepEqual(result.not_chosen, []);
  });

  it("sends exactly the requests README documents, and reads its replies", async () => {
    const readme = readFileSync(
      new URL("../../../README.md", import.meta.url),
      "utf8",
    ).split("\n- **");
    const { id } = await run(first);
    /** A bullet's JSON blocks. */
    const blocks = (title: string) =>
      (readme.find((entry) => entry.startsWith(title)) ?? "")
        .split("```json\n")
        .slice(1)
        .map((block) =>
          (block.split("  ```")[0] ?? "").replace(/^ {2}/gm, "").trim(),
        );
    const [request, reply = ""] = blocks("Ask Hum on an import review**");
    t.reply(reply);
    assert.deepEqual(
      answered(await ask("Which records are blocked?")).map(({ id }) => id),
      ["error.blocked", "error.blocked.parent_error", "error.blocked.asset"],
    );
    const wire = t.requests[0] ?? "";
    assert.equal(JSON.stringify(JSON.parse(wire), null, 2), request);
    assert.equal(JSON.stringify(JSON.parse(wire)), wire);

    const [summaryReply = ""] = blocks("Import summary**");
    t.reply(summaryReply);
    assert.deepEqual(
      answered(await summarise(id)).map((fact) => fact.id),
      ["new", "error", "error.blocked", "error.missing", "new.asset"],
    );
    chooses();
    answered(await ask("What will come in?"));
    const [, summary, all] = t.requests;
    assert.equal(
      summary,
      all?.replace('"import_review.all"', '"import_summary"'),
    );
  });

  for (const job of ["the review", "the summary"] as const)
    describe(`the gateway, for ${job}`, () => {
      let id: string;

      const go = async (
        onto: Partial<Parameters<typeof summariseImport>[0]> = {},
        who: {
          person?: string;
          disclosure?: string;
          signal?: AbortSignal;
        } = {},
        read = async (): Promise<ImportReview | null> => review,
      ): Promise<ImportAskAnswer> => {
        const asker = {
          person: t.sam,
          site,
          disclosure: await t.told(site),
          ...who,
        };
        return job === "the review"
          ? askAboutImport(
              { ...on(), ...onto },
              { ...asker, question: "Which rows have errors?", read },
            )
          : summariseImport(
              { ...on(), imports: t.imports, ...onto },
              { ...asker, id },
            );
      };

      /** Does `meanwhile` when Hum reads the review or the report the `nth` time. */
      const whenRead = (nth: number, meanwhile: () => Promise<unknown>) => {
        let reads = 0;
        const step = async () => {
          if (++reads === nth) await meanwhile();
        };
        return go(
          {
            imports: {
              async report(...of) {
                await step();
                return t.imports.report(...of);
              },
            },
          },
          {},
          async () => {
            await step();
            return review;
          },
        );
      };

      beforeEach(async () => {
        ({ id } = await run(first));
      });

      it("answers with both switches on", async () => {
        answered(await go());
        assert.equal(t.requests.length, 1);
      });

      it("sends nothing where no one ever turned import matching on", async () => {
        site = await t.newSite({ matching: false });
        ({ id } = await run(first));
        const { rows } = await t.h.pool.query(
          "SELECT features FROM site_ai_setting WHERE site_id = $1",
          [site],
        );
        assert.deepEqual(rows, [{ features: {} }]);
        assert.deepEqual(await go(), { outcome: "ai_off" });
        assert.equal(t.requests.length, 0);
      });

      for (const [what, off] of [
        ["import matching", () => switchTo("import_matching", false)],
        ["Ask Hum", () => switchTo("ask_hum", false)],
        ["the site's AI", siteAiOff],
      ] as const) {
        it(`sends nothing with ${what} off`, async () => {
          await off();
          assert.deepEqual(await go(), { outcome: "ai_off" });
          assert.equal(t.requests.length, 0);
        });

        it(`sends nothing when ${what} goes off before it sends`, async () => {
          assert.deepEqual(await whenRead(1, off), { outcome: "ai_off" });
          assert.equal(t.requests.length, 0);
        });
      }

      const changes = [
        [
          "import matching goes off",
          () => switchTo("import_matching", false),
          { outcome: "ai_off" },
        ],
        [
          "Ask Hum goes off",
          () => switchTo("ask_hum", false),
          { outcome: "ai_off" },
        ],
        ["the site's AI goes off", siteAiOff, { outcome: "ai_off" }],
        [
          "the person loses the role",
          () => setRoles(["Viewer"]),
          { error: "role_refused" },
        ],
        [
          "the person loses the site",
          () => setRoles(null),
          { error: "not_found" },
        ],
        ["the site is deleted", removeSite, { error: "not_found" }],
      ] as const;

      for (const [what, change, expected] of changes)
        it(`sends nothing when ${what} after Hum's own last check`, async () => {
          const gateway: AiGateway = {
            ...t.gateway,
            async send(...request) {
              await change();
              return t.gateway.send(...request);
            },
          };
          const result = await go({ gateway });
          assert.equal(t.requests.length, 0, "a request was sent");
          assert.deepEqual(result, expected);
        });

      /** One save each: `switchTo` turns a switch on first, and a request may go between the two. */
      const once = (feature: "ask_hum" | "import_matching") => async () => {
        const saved = await t.ai.setFeature(t.sam, site, feature, false);
        assert.ok(!("error" in saved), JSON.stringify(saved));
      };
      for (const [what, feature, change] of [
        [
          "import matching goes off",
          "import_matching",
          once("import_matching"),
        ],
        ["Ask Hum goes off", "ask_hum", once("ask_hum")],
        ["the site's AI goes off", "", siteAiOff],
      ] as const) {
        const scope = () => `ai_transport:${site}:${feature}`;
        const expected = { outcome: "ai_off" };
        it(`sends nothing when ${what} first, while it waits to send`, async () => {
          const holder = await t.h.pool.connect();
          let changing: Promise<unknown>;
          let asking: Promise<ImportAskAnswer>;
          let reached = () => {};
          const sending = new Promise<void>((resolve) => {
            reached = resolve;
          });
          try {
            await holder.query("BEGIN");
            await holder.query(
              "SELECT pg_advisory_xact_lock_shared(hashtextextended('ai_setting:' || $1, 0))",
              [site],
            );
            // The switch is first in line, and the request behind it.
            changing = change();
            await waitingForLock(`ai_setting:${site}`, "ExclusiveLock");
            asking = go({
              gateway: {
                ...t.gateway,
                send(...request) {
                  reached();
                  return t.gateway.send(...request);
                },
              },
            });
            await Promise.race([sending, asking]);
            await waitingForLock(scope(), "ShareLock");
          } finally {
            await holder.query("ROLLBACK");
            holder.release();
          }
          assert.deepEqual(await asking, expected);
          await changing;
          assert.equal(t.requests.length, 0);
          assert.equal(await locks(true), 0);
        });

        it(`makes the change wait when ${what} before the whole request has gone`, async () => {
          let changing: Promise<unknown> = Promise.resolve();
          let canceled = false;
          const gateway = createAiGateway({
            pool: t.h.appPool,
            config: t.config,
            // Holding the settings, and its request not away yet.
            fetch: async (_url, init) => {
              const signal = init?.signal;
              assert.ok(signal);
              const stopped = new Promise<never>((_resolve, reject) => {
                signal.addEventListener(
                  "abort",
                  () => {
                    canceled = true;
                    reject(signal.reason);
                  },
                  { once: true },
                );
              });
              // Observe rejection immediately while checking the writer's lock.
              void stopped.catch(() => {});
              changing = change();
              await waitingForLock(scope(), "ExclusiveLock");
              assert.equal(t.requests.length, 0);
              return stopped;
            },
          });
          assert.deepEqual(await go({ gateway }), expected);
          await changing;
          assert.equal(canceled, true);
          assert.equal(t.requests.length, 0);
          assert.equal(await locks(true), 0);
        });

        it(`lets the change through when ${what} before the headers, and drops the answer`, async () => {
          let changed = false;
          const answered = whileAnswering(async () => {
            await change();
            changed = true;
          });
          assert.deepEqual(await go(), expected);
          await answered();
          assert.equal(changed, true);
          assert.equal(t.requests.length, 1);
          assert.equal(await locks(true), 0);
        });
      }

      for (const [what, change, expected] of changes.slice(3))
        it(`lets the change through when ${what} meanwhile, and drops the answer`, async () => {
          let changed = false;
          chooses(undefined, async () => {
            await change();
            changed = true;
          });
          assert.deepEqual(await go(), expected);
          assert.equal(changed, true);
          assert.equal(t.requests.length, 1);
        });

      it("sends nothing without a ready provider, and says when it can't reach one", async () => {
        const bare = createAiGateway({ pool: t.h.appPool, config: NO_AI });
        assert.deepEqual(await go({ gateway: bare }), { outcome: "ai_off" });

        const closed = http.createServer();
        await new Promise<void>((done) => closed.listen(0, "127.0.0.1", done));
        const address = closed.address();
        assert.ok(address && typeof address !== "string");
        await new Promise((done) => closed.close(done));
        const moved = parseAiConfig(
          {
            local_servers: [
              {
                id: "plant-model",
                label: "Plant model server",
                base_url: `http://127.0.0.1:${address.port}`,
                check_path: "/check",
                request_path: "/run",
                no_training: true,
              },
            ],
          },
          { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
        );
        const gone = createAiGateway({ pool: t.h.appPool, config: moved });
        // It isn't the server the person was shown.
        assert.deepEqual(await go({ gateway: gone }), {
          outcome: "not_disclosed",
        });
        const disclosure = await disclosureAt(t.h.appPool, moved, t.sam, site);
        assert.deepEqual(await go({ gateway: gone }, { disclosure }), {
          outcome: "try_again",
          why: "unreachable",
        });
        assert.equal(t.requests.length, 0);
      });

      it("sends nothing when what the person was shown isn't so any more", async () => {
        for (const disclosure of [NO_DISCLOSURE, ""])
          assert.deepEqual(await go({}, { disclosure }), {
            outcome: "not_disclosed",
          });
        assert.equal(t.requests.length, 0);
      });

      it("says when the provider refuses, is late or is cancelled", async () => {
        const good = { facts: [] };
        for (const status of [400, 429, 500]) {
          t.reply(good, status);
          assert.deepEqual(
            await go(),
            { outcome: "try_again", why: "bad_status" },
            String(status),
          );
        }
        let sentLate = () => {};
        const late = new Promise<void>((done) => {
          sentLate = done;
        });
        t.reply(good, 200, async () => {
          await new Promise((done) => setTimeout(done, 500));
          sentLate();
        });
        const kept = await go({ limitMs: 200 });
        assert.deepEqual(kept, { outcome: "try_again", why: "timed_out" });
        await late;
        assert.deepEqual(kept, { outcome: "try_again", why: "timed_out" });

        const left = new AbortController();
        t.reply(good, 200, async () => {
          left.abort();
          await new Promise((done) => setTimeout(done, 100));
        });
        assert.deepEqual(await go({}, { signal: left.signal }), {
          outcome: "try_again",
          why: "cancelled",
        });
      });

      it("sends nothing for someone who may not import there", async () => {
        const planner = await t.h.person(`Pia Planner ${job}`);
        await t.h.createSite("Other Plant", [planner], ["Planner"]);
        assert.deepEqual(await go({}, { person: planner }), {
          error: "not_found",
        });
        await setRoles(["Planner"]);
        const unread = async () => assert.fail("the review was read");
        assert.deepEqual(await go({}, {}, unread), { error: "role_refused" });
        assert.equal(t.requests.length, 0);
      });

      for (const [what, roles, error] of [
        ["role", ["Viewer"], "role_refused"],
        ["site", null, "not_found"],
      ] as const) {
        const lose = () => setRoles(roles && [...roles]);

        it(`sends nothing when the person loses the ${what} before it sends`, async () => {
          assert.deepEqual(await whenRead(1, lose), { error });
          assert.equal(t.requests.length, 0);
        });
      }
    });

  it("drops an answer about a review that changed or went meanwhile", async () => {
    const renamed = csv("machines.csv", `${HEADINGS}\nP9,Coil hood,,,,\n`);
    const changes: (() => Promise<unknown>)[] = [
      async () => {
        review = { ...review, preview: await preview(second) };
      },
      async () => {
        const upload = await opened(renamed, { header_row: 1 });
        review = { ...review, uploads: [upload] };
      },
      async () => {
        review = { ...review, open: [] };
      },
      // In place, so comparing the same object with itself isn't enough.
      async () => {
        const row = review.uploads[0]?.sources[0]?.rows[1];
        assert.ok(row);
        row.cells[1] = "Resin Annex";
      },
    ];
    for (const change of changes) {
      chooses(undefined, change);
      assert.deepEqual(await ask("Which rows have errors?"), {
        outcome: "changed",
      });
    }
    let held: ImportReview | null = review;
    chooses(undefined, async () => {
      held = null;
    });
    const read = async () => held;
    const asked = t.requests.length;
    // The second time it is gone before Hum sends anything.
    for (const _ of [1, 2])
      assert.deepEqual(await ask("Which rows have errors?", { read }), {
        outcome: "changed",
      });
    assert.equal(t.requests.length, asked + 1);
  });

  it("drops a summary of an import that was undone or went meanwhile", async () => {
    const { id } = await run({
      files: [{ ...places, sources: [source(placed)] }],
    });
    let reads = 0;
    const gone = await summariseImport(
      {
        ...on(),
        imports: {
          report: async (...of) =>
            ++reads > 1 ? null : t.imports.report(...of),
        },
      },
      { person: t.sam, site, disclosure: await t.told(site), id },
    );
    assert.deepEqual(gone, { outcome: "changed" });

    const plan = await t.imports.undoPlan(site, id);
    assert.ok(plan?.state === "ready");
    chooses(undefined, () =>
      t.imports.undo(t.sam, site, id, { digest: plan.digest }),
    );
    assert.deepEqual(await summarise(id), { outcome: "changed" });
    const asked = t.requests.length;
    assert.deepEqual(await summarise(id), { outcome: "undone" });
    assert.equal(t.requests.length, asked);
  });

  it("knows only this site's imports", async () => {
    const here = site;
    const other = await t.h.createSite("Second Plant", [t.sam], ["Admin"]);
    site = other.id;
    const { id } = await run(first);
    site = here;
    for (const unknown of [id, randomUUID()])
      assert.deepEqual(await summarise(unknown), { error: "not_found" });
    assert.equal(t.requests.length, 0);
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

  it("shows the totals for two questions in one, open decisions too", async () => {
    const both = "Which rows have errors, and what do I need to decide?";
    const decisions = ["all 6", "by_hand 4"];
    assert.deepEqual(shownBy(await ask(both)), [
      ...decisions,
      "error 3",
      "error blocked 1",
      "error missing 2",
    ]);
    const { open } = review;
    review = { ...review, preview: null };
    assert.deepEqual(shownBy(await ask(both)), decisions);
    review = { ...review, open: [...open, ...open] };
    assert.deepEqual(await ask(both), { error: "bad_request" });
    assert.equal(t.requests.length, 0);
  });

  it("names nothing of the import in an error", async () => {
    const { id } = await run(first);
    const quiet = async (failing: Promise<unknown>, message: string) =>
      assert.rejects(failing, (error: Error) => {
        assert.equal(error.message, message);
        return true;
      });
    const report = await t.imports.report(site, id);
    assert.ok(report);
    await quiet(
      summariseImport(
        {
          ...on(),
          imports: {
            report: async () => ({
              ...report,
              counts: { ...report.counts, new: 9 },
            }),
          },
        },
        { person: t.sam, site, disclosure: await t.told(site), id },
      ),
      "an import's counts don't add up",
    );
    const gateway: AiGateway = {
      ...t.gateway,
      send: async () => ({
        sent: false,
        reason: "refused_field",
        field: "Coil pump",
      }),
    };
    await quiet(
      summariseImport(
        { ...on(), gateway, imports: t.imports },
        { person: t.sam, site, disclosure: await t.told(site), id },
      ),
      "the AI gateway refused an import's categories",
    );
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
