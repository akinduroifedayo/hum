import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import type {
  AiSettingsView,
  ImportAskRead,
  ImportFact,
  ImportOutcome,
  ImportPreview,
  ImportReport,
  ImportResult,
} from "@hum/session";
import { createImportApi, type ImportApi } from "../src/import-api.ts";
import {
  type AnswerLine,
  type AskedReview,
  answerWords,
  importStarters,
  noAnswer,
  reviewOf,
  summaryWords,
} from "../src/import-ask-model.ts";
import {
  type Draft,
  draftOf,
  requestOf,
  sourceQuestions,
} from "../src/import-model.ts";
import { asksAboutImports, readAs } from "../src/import-proposals-model.ts";
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";

const { askRoom } = await import("../src/ask/ask-room.ts");
const { AnswerLines, ImportAskPanel, saidFor } = await import(
  "../src/import/ImportAskPanel.tsx"
);
const { AiMark } = await import("../src/pms/pm-drafts/AiMark.tsx");
const { useImportAsk, useImportSummary } = await import(
  "../src/import/useImportAsk.ts"
);
const { ImportReportView } = await import("../src/import/ImportReportView.tsx");
const { SentToAi } = await import("../src/import/ProposalNotes.tsx");
const { ImportPage } = await import("../src/import/ImportPage.tsx");
const { ImportStart } = await import("../src/import/ImportStart.tsx");
const { TryAgain } = await import("../src/shell/States.tsx");
const { AskHumTrigger } = await import("../src/ask/AskHum.tsx");

afterEach(unmountAll);
const settle = () => new Promise((done) => setTimeout(done, 5));

const file = (name: string, sheet: string | null, ...rows: string[]) => ({
  source: {
    name,
    sheet,
    rows: rows.map((cells, i) => ({ row: i + 1, cells: cells.split(",") })),
  },
  upload: { file_name: name.split(" › ")[0] ?? name, file: "U0VDUkVU" },
});
const outcome = (
  result: ImportResult,
  name: string,
  reason: unknown = null,
  kind = "asset",
) => ({ result, name, reason, kind }) as unknown as ImportOutcome;
const link = (position: number, source: string, ...rows: number[]) => ({
  position,
  rows: rows.map((row) => ({ source, row })),
  record_id: null,
});
const fact = (id: string, count: number, more: object = {}) => {
  const [result, state] = id.split(".");
  return {
    id,
    about: "records",
    result,
    kind: null,
    ...(state && { state }),
    required: true,
    count,
    needs_person: result === "error",
    links: [],
    ...more,
  } as unknown as ImportFact;
};
const review = (changes: Partial<AskedReview> = {}): AskedReview => ({
  key: "now",
  request: { files: [], open: [], plan: { digest: "d", sources: [] } },
  outcomes: [],
  questions: new Map(),
  ...changes,
});
const answered = (facts: ImportFact[]): ImportAskRead => ({
  outcome: "answered",
  written_by: "ai",
  facts,
  not_chosen: [],
});

const OUTCOMES = [
  outcome("new", "Coil pump"),
  outcome("error", "Resin tumbler", {
    code: "unknown",
    field: "location",
    value: "Lost Annex",
  }),
  outcome("error", "", { code: "blank", field: "name" }),
];
const errorRows = [
  fact("error", 2),
  fact("error.missing", 1),
  fact("error.unknown", 1, {
    state: undefined,
    reason: "unknown",
    required: false,
    links: [link(1, "assets.csv", 4)],
  }),
  fact("error.blank", 1, {
    state: undefined,
    reason: "blank",
    required: false,
    links: [link(2, "assets.csv", 5)],
  }),
];

describe("where Ask Hum is offered (#1498)", () => {
  const view = (features: object, changes: object = {}) =>
    ({
      mode: "on",
      status: { kind: "ready", provider: { id: "p", label: "Plant model" } },
      features,
      import_disclosure: "shown",
      ...changes,
    }) as unknown as AiSettingsView;
  it("needs both switches and a destination that was shown", () => {
    assert.ok(asksAboutImports(view({ ask_hum: true, import_matching: true })));
    for (const off of [
      view({ ask_hum: false, import_matching: true }),
      view({ ask_hum: true, import_matching: false }),
      view(
        { ask_hum: true, import_matching: true },
        { import_disclosure: null },
      ),
      view(
        { ask_hum: true, import_matching: true },
        { mode: "off", status: { kind: "off" } },
      ),
    ])
      assert.equal(asksAboutImports(off), false);
  });
  it("reserves a row above narrow import actions for both minimized Ask controls", () => {
    const read = (file: string) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const css = read("import.css");
    // Neither the full-screen frame nor its absolute pill can reserve space.
    for (const selector of [
      ".ask-frame.is-docked",
      ".ask-frame.is-docked .ask-pill",
    ]) {
      const rule = css.split(`.import-page ${selector} {`)[1]?.split("}")[0];
      assert.match(rule ?? "", /position: static;/);
    }
    const minimized = (sheet: boolean, pillHost: object | null = null) =>
      mount(ImportAskPanel as Drawn["type"], {
        ask: { view: "minimized", turns: [] },
        sheet,
        pillHost,
      }).tree() as Drawn;
    const frame = minimized(true);
    assert.equal(frame.props.className, "ask-frame is-docked");
    assert.equal(elements(frame).filter((e) => e.type === "button").length, 2);
    assert.equal(minimized(false).props.className, "ask-frame");
    const host = { nodeType: 1, closest: () => null };
    const portal = minimized(true, host);
    assert.equal(Reflect.get(portal, "containerInfo"), host);
    assert.match(
      read("import/OpenImport.tsx"),
      /className="import-narrow-foot">\s*<div ref=\{onReview\?\.pillHost\}[^>]*\/>[\s\S]*?\{actions\}/,
    );
  });

  it("keeps both import bottom bars clear of an Ask Hum bar that floats", () => {
    const room = new Map<string, string>();
    const shell = {
      style: {
        setProperty: (name: string, value: string) => room.set(name, value),
        removeProperty: (name: string) => room.delete(name),
      },
    };
    const pill = { offsetWidth: 181, offsetHeight: 42, closest: () => shell };
    const before = globalThis.ResizeObserver;
    let grown = () => {};
    globalThis.ResizeObserver = class {
      constructor(measure: () => void) {
        grown = measure;
      }
      observe() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const letGo = askRoom(pill as unknown as HTMLElement);
      assert.equal(room.get("--ask-pill-width"), "181px");
      Object.assign(pill, { offsetWidth: 360, offsetHeight: 60 });
      grown();
      assert.deepEqual(Object.fromEntries(room), {
        "--ask-pill-width": "360px",
        "--ask-pill-height": "60px",
      });
      letGo?.();
      assert.equal(room.size, 0);
    } finally {
      globalThis.ResizeObserver = before;
    }

    const read = (file: string) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    // The shell's own bar stays up on the report, where the import's has gone.
    assert.equal(
      read("ask/AskHum.tsx").match(
        /<div ref=\{askRoom\} className="ask-pill">/g,
      )?.length,
      2,
    );
    // A docked bar is in the flow, so it must not be reserved for twice.
    const refOf = (sheet: boolean) =>
      elements(
        mount(ImportAskPanel as Drawn["type"], {
          ask: { view: "minimized", turns: [] },
          sheet,
          pillHost: null,
        }).tree(),
      ).find((e) => e.props.className === "ask-pill")?.props.ref;
    assert.equal(refOf(false), askRoom);
    assert.equal(refOf(true), null);

    const css = read("import.css").replace(/\s+/g, " ");
    const floats = ".shell:has(.ask-frame:not(.is-docked) > .ask-pill)";
    const rule = (bar: string) =>
      css.split(`${floats} ${bar} {`)[1]?.split("}")[0] ?? "";
    assert.match(
      rule(".import-foot"),
      /--import-ask-room: calc\(var\(--ask-pill-width[\s\S]*padding-inline-end: var\(--import-ask-room\)/,
    );
    // With more in it than fits beside the bar, it takes another row. Running on
    // under the bar instead would leave a button there until it is scrolled.
    assert.match(rule(".import-foot"), /flex-wrap: wrap;/);
    assert.match(rule(".import-foot"), /[^-]height: auto;/);
    assert.match(rule(".import-foot > *"), /flex-shrink: 1;/);
    assert.match(rule(".import-foot > .import-filters"), /flex-wrap: wrap;/);
    // The rows it adds lift the toast that says an import is done, too.
    assert.match(
      read("import/ImportSheet.tsx"),
      /<footer ref=\{liftToast\} className="import-foot">/,
    );
    assert.match(
      css.split(".shell:has(.import-foot) .shell-toast-region {")[1] ?? "",
      /^ bottom: calc\([^;]*var\(--toast-action-bar-height, 48px\)/,
    );
    assert.match(
      rule(".import-narrow-foot"),
      /padding-block-end: calc\(var\(--ask-pill-height/,
    );
  });

  it("takes the bar's button while files are open, and gives it back", () => {
    const pressed: string[] = [];
    const ask = {
      enabled: false,
      state: { kind: "closed" },
      triggerRef: { current: null },
      press: () => pressed.push("backlog"),
    } as never;
    assert.equal(AskHumTrigger({ ask }), null);
    const button = AskHumTrigger({
      ask,
      instead: { open: true, press: () => pressed.push("import") },
    }) as unknown as Drawn;
    assert.equal(button.props["aria-expanded"], true);
    button.props.onClick();
    assert.deepEqual(pressed, ["import"]);
  });
});

const words = (tree: unknown): string[] =>
  elements(tree).map((e) =>
    [e.props.children]
      .flat()
      .filter((child) => typeof child === "string")
      .join("")
      .replace(/[\u2066-\u2069]/g, "")
      .trim(),
  );

describe("what the page says before a file is chosen", () => {
  const SAYS =
    "The import report can ask for a summary automatically. For that summary, and when you use Ask Hum, Plant model gets only the kind of question and Hum’s fixed category names. It doesn’t get your words or anything from your files.";
  const start = async (features: object) => {
    const page = mount(ImportPage as Drawn["type"], {
      session: {
        sites: [{ id: "s1", code: "OP1", name: "Osier Plant" }],
        currentSiteCode: "OP1",
      },
      organisation: "Reed Foods",
      api: {
        list: async () => ({ ok: true, value: [] }),
        matches: async () => ({ ok: true, value: [] }),
        read: async () => assert.fail("no file was chosen"),
        summary: async () => assert.fail("nothing was imported"),
      },
      ai: {
        settings: async () => ({
          ok: true,
          value: {
            mode: "on",
            status: {
              kind: "ready",
              provider: { id: "p", label: "Plant model" },
            },
            features,
            import_disclosure: "shown",
          },
        }),
      },
      online: true,
      layout: "wide",
      narrow: false,
      notify: () => {},
      nav: {},
      onDirty: () => {},
      onImported: () => {},
      onSignedOut: () => {},
      onRefused: () => {},
      onAsk: () => {},
    });
    page.tree();
    await settle();
    const drawn = elements(page.tree());
    assert.ok(drawn.some((e) => e.type === ImportStart));
    const panel = drawn.find((e) => e.type === SentToAi);
    return panel
      ? words(mount(SentToAi as Drawn["type"], panel.props).tree())
      : [];
  };

  it("says what the summary and Ask Hum send, apart from what matching sends", async () => {
    Object.assign(globalThis, { window: new EventTarget() });
    try {
      const both = await start({ ask_hum: true, import_matching: true });
      const matching = await start({ ask_hum: false, import_matching: true });
      assert.equal(both.filter((text) => text === SAYS).length, 1);
      assert.deepEqual(
        both.filter((text) => text !== SAYS),
        matching,
        "matching's own words stay as they were",
      );
      assert.deepEqual(
        await start({ ask_hum: true, import_matching: false }),
        [],
      );
    } finally {
      unmountAll();
      Reflect.deleteProperty(globalThis, "window");
    }
  });
});

describe("what a question goes out with", () => {
  const pumps = file("a.xlsx › Pumps", "Pumps", "ID,Name,Place", "1,Fan,Bay");
  const beds = {
    ...file("a.xlsx › Beds", "Beds", "Title,", "ID,Name", "2,Bed"),
    upload: pumps.upload,
  };
  const sheets = new Map([[pumps.upload, ["Cover", "Pumps", "Beds"]]]);
  const of = (drafts: Draft[], preview: ImportPreview | null = null) => {
    const got = reviewOf({
      drafts,
      sheets,
      questions: drafts.flatMap((d) =>
        sourceQuestions(d).map((q) => ({ d, ...q })),
      ),
      nameOf: ({ target }) => `asks ${target}`,
      set: requestOf(drafts),
      preview,
    });
    assert.ok(got);
    return got;
  };

  it("names each sheet by its place among all that Hum read, and what it still asks", () => {
    const first = draftOf(pumps, 1);
    const { request, questions } = of([first, draftOf(beds, null)]);
    assert.deepEqual(
      request.open.map(({ sheet, what }) => [sheet, what]),
      [
        ["f1s2", "kind"],
        ["f1s3", "header_row"],
      ],
    );
    assert.equal(request.plan, null);
    assert.equal(questions.size, 2);
    assert.deepEqual(request.files[0]?.sources, [
      { sheet: "Pumps", header_row: 1 },
      { sheet: "Beds", header_row: null },
    ]);
  });

  it("links blank work order choices to the page's question", () => {
    const d = draftOf(file("jobs.csv", null, "ID,Status", "J1,"), 1);
    const review = reviewOf({
      drafts: [{ ...d, ...readAs(d, ["work_order"]) }],
      sheets: new Map([[d.upload, [null]]]),
      questions: [{ d, kind: "work_order", target: "blanks", values: 1 }],
      nameOf: ({ target }) => target.toString(),
      set: null,
      preview: null,
    });
    assert.equal(review?.request.open.at(-1)?.what, "blanks");
    assert.deepEqual([...(review?.questions.values() ?? [])].at(-1), {
      at: 0,
      name: "blanks",
    });
  });

  it("asks once for each decision the page counts, and changes with each", () => {
    const first = draftOf(pumps, 1);
    const read = { ...first, ...readAs(first, ["asset"]) };
    const before = of([read]);
    assert.deepEqual(
      before.request.open.map(({ what, column }) => [what, column]),
      sourceQuestions(read).map(({ target }) =>
        typeof target === "number" ? ["column", target] : [target, null],
      ),
    );
    assert.notEqual(before.key, of([first]).key);
    assert.equal(before.key, of([read]).key);
    assert.ok(!before.key.includes("U0VDUkVU"), "the key holds no file");
  });

  it("goes to its own routes, and only when it is told to", async () => {
    const calls: [string, unknown][] = [];
    const api = createImportApi((async (url: string, init: RequestInit) => {
      calls.push([String(url), JSON.parse(String(init.body))]);
      return new Response(JSON.stringify({ outcome: "ai_off" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as never);
    const { signal } = new AbortController();
    const request = { files: [], open: [], plan: null };
    const body = { ...request, question: "What is new?", disclosure: "shown" };
    assert.ok((await api.ask("s 1", body, signal)).ok);
    assert.ok((await api.summary("s 1", "i1", "shown", signal)).ok);
    assert.deepEqual(calls, [
      ["/api/sites/s%201/imports/ask", body],
      ["/api/sites/s%201/imports/i1/summary", { disclosure: "shown" }],
    ]);
  });
});

describe("an answer in Hum's words", () => {
  it("puts the rows and their reasons first, read from the page and not the AI", () => {
    const { text, lines } = answerWords(errorRows, [], { outcomes: OUTCOMES });
    assert.equal(text, "2 records, all with an error.");
    assert.deepEqual(
      lines.map(({ title, meta }) => [title, ...meta]),
      [
        [
          "Resin tumbler",
          "assets.csv · Row 4",
          "Location “Lost Annex” isn’t in Hum. Import locations first.",
        ],
        ["blank", "assets.csv · Row 5", "Name is blank."],
        ["Missing something", "1 record"],
      ],
    );
    assert.deepEqual(lines[0]?.target, {
      to: "records",
      kind: "asset",
      result: "error",
      source: "assets.csv",
    });
  });

  // One old number in two files, whose rows don't say the same.
  const TWICE = [
    outcome("error", "Osier fan", { code: "rows_differ", rows: [2, 3] }),
  ];
  const twice = {
    position: 0,
    rows: [
      { source: "zone0.csv", row: 2 },
      { source: "zone1.csv", row: 3 },
      { source: "zone0.csv", row: 7 },
    ],
    record_id: null,
  };
  const FILES = [
    ["zone0.csv · Row 2, 7", "zone0.csv"],
    ["zone1.csv · Row 3", "zone1.csv"],
  ];
  const placed = (lines: readonly AnswerLine[]) =>
    lines.flatMap(({ meta, target }) =>
      target.to === "records" && target.source
        ? [[meta[0], target.source]]
        : [],
    );

  it("gives each file that holds a record its own rows and link, and counts it once", () => {
    const error = fact("error", 1, { links: [twice] });
    const by = answerWords(
      [
        error,
        fact("error.rows_differ", 1, {
          state: undefined,
          reason: "rows_differ",
          required: false,
          links: [twice],
        }),
      ],
      [],
      { outcomes: TWICE },
    );
    assert.equal(by.text, "1 record, with an error.");
    assert.deepEqual(placed(by.lines), FILES);
    // Asked about row 3 alone, Hum answers without the AI.
    const row = saidFor(
      { about: "now", read: { outcome: "unsupported", show: [error] } },
      review({ outcomes: TWICE }),
    );
    assert.deepEqual(placed(row.lines), FILES);
    const summary = summaryWords([error], TWICE, null);
    assert.ok(summary.sentences.includes("Didn’t come in: 1 with an error."));
    assert.deepEqual(placed(summary.lines), FILES);
    for (const lines of [by.lines, row.lines, summary.lines])
      assert.equal(new Set(lines.map(({ key }) => key)).size, lines.length);
  });

  it("opens the whole import for a count over several kinds, and one kind's list for its own", () => {
    const outcomes = [
      ...Array.from({ length: 25 }, () => outcome("error", "Osier fan")),
      outcome("error", "Thorn Alder", null, "person"),
      outcome("new", "Coil pump"),
    ];
    const first = Array.from({ length: 20 }, (_, at) =>
      link(at, "assets.csv", at + 2),
    );
    const of = (kind: string, count: number, links: unknown[]) =>
      fact(`error.${kind}`, count, { state: undefined, kind, links });
    const { lines } = answerWords(
      [
        // The server links 20 at most, so its links can't say there are people.
        fact("error", 26, { links: first }),
        fact("new", 1, { links: [link(26, "assets.csv", 40)] }),
        of("asset", 25, first),
        of("person", 1, [link(25, "people.csv", 2)]),
      ],
      [],
      { outcomes },
    );
    const counted = lines.flatMap(({ title, meta, target }) =>
      target.to === "records" && !target.source
        ? [[title, meta[0], target.kind]]
        : [],
    );
    assert.deepEqual(counted, [
      ["Errors", "26 records", null],
      ["New", "1 record", "asset"],
      ["Errors · Assets", "25 records", "asset"],
      ["Errors · People", "1 record", "person"],
    ]);
  });

  it("links the records missing something whichever reasons the AI names", () => {
    const links = [link(1, "assets.csv", 4), link(2, "assets.csv", 5)];
    const missing = fact("error.missing", 2, { links });
    const blank = fact("error.missing.blank", 1, {
      reason: "blank",
      required: false,
      links: links.slice(1),
    });
    for (const picked of [[missing], [missing, blank]])
      assert.deepEqual(
        placed(answerWords(picked, [], { outcomes: OUTCOMES }).lines),
        [
          ["assets.csv · Row 4", "assets.csv"],
          ["assets.csv · Row 5", "assets.csv"],
        ],
      );
  });

  it("never takes none of one kind for none at all", () => {
    const say = (id: string, more: object = {}) =>
      answerWords([fact(id, 0, more)], [], { outcomes: OUTCOMES }).text;
    assert.equal(say("error"), "No errors.");
    assert.equal(
      say("error.blocked", { kind: "asset" }),
      "Waiting for another record · Assets: none.",
    );
    assert.equal(say("skipped", { kind: "part" }), "Skipped · Parts: none.");
  });

  it("shows nothing of an answer about files that changed since", () => {
    const read = answered(errorRows);
    const now = review({ outcomes: OUTCOMES });
    assert.equal(saidFor({ about: "now", read }, now).lines.length, 3);
    const old = saidFor({ about: "before", read }, now);
    assert.deepEqual(old, {
      text: "This import changed since you asked, so Hum hid the answer.",
      again: true,
      lines: [],
      ai: false,
    });
  });

  it("marks only the AI's answer, and offers to ask again only where that helps", () => {
    const now = review({ outcomes: OUTCOMES });
    const by = (read: ImportAskRead) => saidFor({ about: "now", read }, now);
    assert.ok(by(answered(errorRows)).ai);
    const cannot = by({
      outcome: "unsupported",
      show: [
        fact("error", 2, {
          links: [link(1, "assets.csv", 4)],
        }),
      ],
    });
    assert.ok(!cannot.ai && !cannot.again && cannot.lines.length);
    assert.deepEqual(
      (["ai_off", "not_disclosed", "changed", "undone"] as const).map(
        (outcome) => noAnswer({ outcome }).again,
      ),
      [false, false, true, false],
    );
    assert.ok(noAnswer({ outcome: "try_again", why: "timed_out" }).again);
  });

  it("suggests only what these files can answer", () => {
    assert.deepEqual(importStarters(review({ outcomes: OUTCOMES })), [
      "What will come in?",
      "Which rows have errors, and why?",
    ]);
    const undecided = review();
    undecided.request.plan = null;
    assert.deepEqual(importStarters(undecided), [
      "What is left for me to decide?",
    ]);
  });
});

describe("one question at a time", () => {
  type Ask = ReturnType<typeof useImportAsk>;
  const drive = (ask: ImportApi["ask"]) => {
    const lost: string[] = [];
    const page = mount(
      (() =>
        useImportAsk({
          api: { ask } as ImportApi,
          siteId: "s1",
          onLost: (error) => lost.push(error),
        })) as never,
      {},
    );
    return { now: () => page.tree() as Ask, lost };
  };

  it("sends once however often it is pressed, and again only when asked to", async () => {
    let sent = 0;
    const { now } = drive(async () => {
      sent++;
      return { ok: true, value: { outcome: "try_again", why: "timed_out" } };
    });
    assert.ok(now().ask("What is new?", review(), "shown"));
    assert.equal(now().ask("What is new?", review(), "shown"), false);
    assert.equal(now().waiting, true);
    await settle();
    assert.equal(sent, 1);
    const [turn] = now().turns;
    assert.equal(turn?.read?.outcome, "try_again");
    now().ask("What is new?", review(), "shown", turn?.id);
    await settle();
    assert.equal(sent, 2);
    assert.equal(now().turns.length, 1, "it takes the failed one's place");
  });

  it("stops the request when the conversation ends, and drops a late answer", async () => {
    let stopped: AbortSignal | undefined;
    let answer: (read: ImportAskRead) => void = () => {};
    const { now } = drive(async (_, __, signal) => {
      stopped = signal;
      const value = await new Promise<ImportAskRead>((done) => {
        answer = done;
      });
      return { ok: true, value };
    });
    now().ask("What is new?", review(), "shown");
    now().end();
    assert.ok(stopped?.aborted);
    answer(answered([fact("new", 1)]));
    await settle();
    assert.deepEqual(now().turns, []);
  });

  it("clears the question and hands over when the person may not import any more", async () => {
    const { now, lost } = drive(
      async () =>
        ({
          ok: false,
          error: { error: "role_refused" },
        }) as never,
    );
    now().ask("What is new?", review(), "shown");
    await settle();
    assert.deepEqual([lost, now().turns], [["role_refused"], []]);
  });
});

describe("the summary of an import that ran", () => {
  const RAN = [
    fact("new", 3),
    fact("new.person", 1, {
      state: undefined,
      kind: "person",
      needs_person: true,
    }),
    fact("new.pm", 0, { state: undefined, kind: "pm" }),
    ...(["refreshed", "no_change", "skipped", "left_out"] as const).map((r) =>
      fact(r, 0),
    ),
    ...errorRows,
  ];
  it("says what came in, what didn't and what needs a person", () => {
    const { sentences, lines } = summaryWords(RAN, OUTCOMES, null);
    assert.deepEqual(sentences, [
      "Came in: 3 new.",
      "Didn’t come in: 2 with an error.",
      "Needs a person: 2 with an error and 1 person not invited.",
    ]);
    assert.deepEqual(
      lines.map(({ title }) => title),
      ["Resin tumbler", "blank"],
    );
    assert.deepEqual(summaryWords([fact("new", 0)], [], "asset").sentences, [
      "Nothing came in.",
    ]);
  });

  it("links what needs a person when the AI picks only what it must", () => {
    const outcomes = [
      ...OUTCOMES,
      outcome("new", "Thorn Alder", null, "person"),
      outcome("new", "Coil check", null, "pm"),
      outcome("skipped", "Osier fan", { code: "edited", differences: [] }),
    ];
    const inert = (kind: string, position: number) =>
      fact(`new.${kind}`, 1, {
        state: undefined,
        kind,
        needs_person: true,
        links: [link(position, `${kind}.csv`, 2)],
      });
    const { sentences, lines } = summaryWords(
      [
        fact("new", 3, { links: [link(0, "assets.csv", 2)] }),
        inert("person", 3),
        inert("pm", 4),
        fact("skipped", 1, {
          needs_person: true,
          links: [link(5, "assets.csv", 6)],
        }),
        fact("error", 2, {
          links: [link(1, "assets.csv", 4), link(2, "assets.csv", 5)],
        }),
      ],
      outcomes,
      null,
    );
    assert.equal(
      sentences.at(-1),
      "Needs a person: 2 with an error, 1 skipped, 1 person not invited and 1 PM switched off.",
    );
    assert.deepEqual(
      lines.map(({ title, meta, target }) => [
        title,
        meta[0],
        target.to === "records" && [target.kind, target.result],
      ]),
      [
        ["Resin tumbler", "assets.csv · Row 4", ["asset", "error"]],
        ["blank", "assets.csv · Row 5", ["asset", "error"]],
        ["Osier fan", "assets.csv · Row 6", ["asset", "skipped"]],
        ["New · People", "1 record", ["person", "new"]],
        ["New · PMs", "1 record", ["pm", "new"]],
      ],
    );
  });

  it("asks once by itself, and again only by the person", async () => {
    let sent = 0;
    const page = mount(
      (() =>
        useImportSummary({
          api: {
            summary: async () => {
              sent++;
              return { ok: false, error: { error: "unreachable" } };
            },
          } as never,
          siteId: "s1",
          onLost: () => assert.fail("nobody lost access"),
        })) as never,
      {},
    );
    const now = () => page.tree() as ReturnType<typeof useImportSummary>;
    now().ask({ id: "i1" }, { id: "shown", provider: "Plant model" });
    now().ask({ id: "i1" }, { id: "shown", provider: "Plant model" });
    await settle();
    assert.equal(now().summary?.read?.outcome, "try_again");
    assert.equal(sent, 1);
    now().again();
    await settle();
    assert.equal(sent, 2);
    now().clear();
    assert.equal(now().summary, null);
  });

  it("leaves the report's own counts alone with the AI off, and after Undo", () => {
    const counts = {
      new: 1,
      refreshed: 0,
      no_change: 0,
      skipped: 0,
      left_out: 0,
      error: 2,
    };
    const report = {
      id: "i1",
      number: 1,
      kind: "asset",
      file_name: "assets.csv",
      headers: [],
      counts,
      outcomes: OUTCOMES.map((o) => ({ ...o, rows: [1] })),
      missing: [],
      kept: [],
      undone: null,
      created_by: "Ada",
      created_at: "2026-12-01T00:00:00Z",
    } as unknown as ImportReport;
    const heading: { current: object | null } = { current: null };
    const shown = (summary: object | null, undone: object | null = null) => {
      const drawn = elements(
        mount(ImportReportView as Drawn["type"], {
          report: { ...report, undone },
          summary,
          siteName: "Osier Plant",
          when: () => "Today",
          undo: null,
          compact: false,
          narrow: true,
          heading,
          onNext: () => {},
        }).tree(),
      );
      const text = drawn.flatMap((e) => e.props.children);
      assert.ok(text.includes("1 new and 2 with an error make 3 records."));
      return drawn.flatMap((e) =>
        typeof e.type === "function" && e.type.name === "SummaryPanel"
          ? [mount(e.type, e.props).tree()]
          : [],
      );
    };
    const summary = (read: ImportAskRead) => ({
      read,
      provider: "Plant model",
      online: true,
      onAgain: () => {},
    });
    assert.deepEqual(shown(null), []);
    assert.deepEqual(shown(summary({ outcome: "ai_off" })), [null]);
    assert.deepEqual(shown(summary(answered(RAN)), { by: "Ada", at: "" }), []);
    const [panel] = shown(summary(answered(RAN)));
    assert.ok(elements(panel).some((e) => e.type === AnswerLines));
    const by = (tree: unknown) => [
      elements(tree).filter((e) => e.type === AiMark).length,
      words(tree).filter((text) => text === "Written by Hum").length,
    ];
    assert.deepEqual(by(panel), [1, 1]);
    // The button goes as Hum asks again, so the heading above takes its focus.
    const did: string[] = [];
    heading.current = { focus: () => did.push("heading") };
    const [failed] = shown({
      ...summary({ outcome: "try_again", why: "timed_out" }),
      onAgain: () => did.push("asked"),
    });
    const again = elements(failed).find((e) => e.type === TryAgain);
    again?.props.onClick();
    assert.deepEqual(did, ["heading", "asked"]);
    // Until there is a summary, nobody wrote one.
    for (const read of [
      null,
      { outcome: "try_again", why: "timed_out" },
    ] as const)
      assert.deepEqual(
        by(shown({ ...summary({ outcome: "ai_off" }), read })[0]),
        [0, 0],
      );
  });
});
