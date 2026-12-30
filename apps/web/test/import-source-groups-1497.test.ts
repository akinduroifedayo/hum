import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportOutcome,
  type ImportPreview,
  type ImportReadAs,
  type ImportReason,
  type ImportRef,
  type ImportReport,
  type ImportSet,
  type ImportSourceOption,
  type ImportSourceQuestion,
  readSystemChoice,
} from "@hum/session";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createImportApi } from "../src/import-api.ts";
import {
  importCopy,
  importReason,
  importReasonParts,
} from "../src/import-copy.ts";
import {
  type Draft,
  type SourceAnswer,
  type SourceChoices,
  takeBack,
} from "../src/import-model.ts";
import { noSupply } from "../src/import-supply.ts";
import {
  button,
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";

const { OpenImport } = await import("../src/import/OpenImport.tsx");
const { ImportReportView } = await import("../src/import/ImportReportView.tsx");
const { SourceQuestion } = await import("../src/import/SourceQuestions.tsx");

afterEach(unmountAll);

const ONE = "1d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1497";
const HEADERS = ["ID", "Name"];
const SAY = "Say where it’s from";

type Source = ImportSet["files"][number]["sources"][number];
type Answer = { status: number; body: object };

/** One joint import that held two systems with the same columns. */
const system = (
  file: string | null,
  files = [file ?? ""],
  fits = true,
): ImportSourceOption => ({
  import: { id: ONE, number: 1 },
  file,
  files,
  kinds: ["asset"],
  fits,
});
const NORTH = system("north.csv", ["north.csv", "north-may.csv"]);
const SOUTH = system("south.csv");
const ALL = system(null, ["north.csv", "south.csv"]);

const question = (
  source: string,
  could_be: ImportSourceOption[] = [],
  suggested: ImportSourceOption | null = null,
): ImportSourceQuestion => ({
  source,
  kinds: ["asset"],
  group: true,
  suggested: suggested && { import: suggested.import, file: suggested.file },
  could_be,
});
const needed = (...files: ImportSourceQuestion[]): Answer => ({
  status: 409,
  body: { error: "sources_needed", files },
});
const preview = (
  read_as?: ImportReadAs[],
  outcomes: ImportOutcome[] = [outcome("new")],
): Answer => ({
  status: 200,
  body: {
    outcomes,
    counts: countImport(outcomes),
    missing: [],
    ...(read_as ? { read_as } : {}),
    digest: "d".repeat(64),
  } satisfies ImportPreview,
});
function outcome(
  result: ImportOutcome["result"],
  reason: ImportOutcome["reason"] = null,
): ImportOutcome {
  return {
    kind: "asset",
    origins: [{ source: "a.csv", row: 2 }],
    rows: [2],
    source_id: "7",
    name: "Press",
    result,
    reason,
    parent: null,
    location: null,
  };
}

const text = (tree: unknown) =>
  renderToStaticMarkup(tree as ReactElement)
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");
const tick = () => new Promise((settled) => setTimeout(settled));
/** Until Hum has answered, also where its answer has the page ask once more. */
const settle = async (page: Mounted) => {
  for (let i = 0; i < 2; i++) {
    page.tree();
    await tick();
  }
};

async function open(
  answer: (sources: Source[], path: string) => Answer,
  { files = ["a.csv", "b.csv"], narrow = false } = {},
  nodeOf?: Parameters<typeof mount>[2],
) {
  const sent: Source[][] = [];
  const api = createImportApi(async (input, init) => {
    const body = JSON.parse(String(init?.body)) as ImportSet;
    const sources = body.files.flatMap((f) => f.sources);
    // Whatever goes out is an answer the contract can read.
    for (const source of sources)
      assert.ok(readSystemChoice({ ...source }), JSON.stringify(source));
    sent.push(sources);
    const { status, body: reply } = answer(sources, String(input));
    return Response.json(reply, { status });
  });
  const props = {
    siteId: "site",
    siteName: "Plant",
    supplied: noSupply,
    sets: [
      {
        id: "1",
        name: "Machines",
        updated_at: "",
        headers: HEADERS,
        mappings: [{ kind: "asset", columns: [null, "name"], identify: 0 }],
      },
    ],
    past: [],
    when: () => "1 Dec",
    open: {
      issues: [],
      items: files.map((name) => ({
        upload: { file_name: name, file: "" },
        source: {
          name,
          sheet: null,
          rows: [
            { row: 1, cells: HEADERS },
            { row: 2, cells: ["7", "Press"] },
          ],
        },
      })),
    },
    api,
    online: true,
    compact: false,
    narrow,
    heading: { current: null },
    onDone: () => {},
    onAnother: () => {},
    onLost: () => {},
  };
  const page = mount(OpenImport as Drawn["type"], props, nodeOf);
  page.tree();
  await tick();
  const press = async (label: string) => {
    button(page.tree(), label).props.onClick();
    await settle(page);
  };
  const change = (file: string) => {
    // On `Whole import` the files' lines are in the table of counts.
    const table = elements(page.tree()).find(
      (e) => nameOf(e) === "ImportCountsTable",
    );
    const lines = (table?.props.groups ?? []).flatMap((g: { file: unknown }) =>
      elements(g.file as Drawn),
    );
    const found = [...elements(page.tree()), ...lines].find(
      (e) => e.props["aria-label"] === `Change where ${file} is from`,
    );
    found?.props.onClick();
    return !!found;
  };
  const asked = (): SourceChoices & { needed: boolean } => {
    const { choices, needed } = one(page.tree(), "SourceQuestion").props;
    return { ...choices, needed };
  };
  const answerWith = async (from: SourceAnswer) => {
    one(page.tree(), "SourceQuestion").props.onConfirm(from);
    await settle(page);
  };
  const last = () =>
    (sent.at(-1) ?? []).map(({ continues, continues_file, system }) => ({
      ...(continues === undefined ? {} : { continues }),
      ...(continues_file === undefined ? {} : { continues_file }),
      ...(system === undefined ? {} : { system }),
    }));
  return { page, sent, press, change, asked, answer: answerWith, last };
}
const has = (page: Mounted, name: string) =>
  elements(page.tree()).some((e) => nameOf(e) === name);
const hasButton = (page: Mounted, label: string) =>
  elements(page.tree()).some(
    (e) => e.type === "button" && e.props.children === label,
  );
const whole = (page: Mounted) => {
  one(page.tree(), "Tabs").props.onSelectionChange("whole");
  return text(page.tree());
};
const isNew = (system: string): SourceAnswer => ({ continues: null, system });

describe("two files of one kind, with nothing in Hum yet", () => {
  /** Each new file of a kind needs a key. */
  const first = (sources: Source[]) => {
    const names = ["a.csv", "b.csv", "c.csv"];
    const open = sources.flatMap((s, i) =>
      s.system === undefined ? [question(names[i] ?? "")] : [],
    );
    return open.length ? needed(...open) : preview();
  };

  it("asks once if they are together, and keeps them apart when they aren't", async () => {
    const { page, press, asked, answer, last } = await open(first);
    assert.deepEqual(last(), [{}, {}]);
    assert.match(whole(page), /Where is b\.csv from\?.*It came with a\.csv/);
    assert.ok(!hasButton(page, "Import 1 asset"));
    await press(SAY);
    const { draft, systems, fresh, options } = asked();
    assert.equal(draft.source.name, "b.csv");
    assert.deepEqual(options, []);
    assert.deepEqual(systems, [{ key: "1", files: ["a.csv"] }]);
    await answer(isNew(fresh));
    assert.deepEqual(last(), [
      { continues: null, system: "1" },
      { continues: null, system: "2" },
    ]);
    assert.ok(hasButton(page, "Import 1 asset"));
    const drawn = whole(page);
    assert.equal(drawn.match(/apart from the other files/g)?.length, 2);
  });

  it("gives files of one system one key", async () => {
    const { page, press, answer, last } = await open(first);
    await press(SAY);
    await answer(isNew("1"));
    assert.deepEqual(last(), [
      { continues: null, system: "1" },
      { continues: null, system: "1" },
    ]);
    const drawn = whole(page);
    assert.match(drawn, /From a system new to Hum, the same as b\.csv/);
    assert.match(drawn, /From a system new to Hum, the same as a\.csv/);
  });

  it("asks a third file about each system so far", async () => {
    const { press, asked, answer, last } = await open(first, {
      files: ["a.csv", "b.csv", "c.csv"],
    });
    await press(SAY);
    await answer(isNew("2"));
    await press(SAY);
    const { draft, systems, fresh } = asked();
    assert.equal(draft.source.name, "c.csv");
    assert.deepEqual(systems, [
      { key: "1", files: ["a.csv"] },
      { key: "2", files: ["b.csv"] },
    ]);
    assert.equal(fresh, "3");
    await answer(isNew("2"));
    assert.deepEqual(
      last().map(({ system }) => system),
      ["1", "2", "2"],
    );
  });

  it("returns to the Whole import action that opened the source question", async () => {
    const focused: string[] = [];
    const { page, press, answer, sent } = await open(first, {}, (element) => {
      if (element.props.children === SAY)
        return { focus: () => focused.push(SAY) };
      if (element.props.className !== "import-whole") return null;
      const groups = one(element, "ImportCountsTable").props.groups;
      return {
        querySelector(selector: string) {
          const line = groups
            .flatMap((g: { file: Drawn }) => elements(g.file))
            .find(
              (e: Drawn) =>
                e.props["data-source-action"] &&
                selector ===
                  `button[data-source-action="${e.props["data-source-action"]}"]`,
            );
          return (
            line && { focus: () => focused.push(line.props["aria-label"]) }
          );
        },
      };
    });
    const dismiss = () => {
      one(page.tree(), "SourceQuestion").props.onClose();
      assert.equal(one(page.tree(), "Tabs").props.selectedKey, "whole");
    };
    await press(SAY);
    dismiss();
    assert.deepEqual(focused, [SAY]);
    await press(SAY);
    await answer(isNew("1"));
    whole(page);
    const before = sent.length;
    const label = "Change where a.csv is from";
    const groups = one(page.tree(), "ImportCountsTable").props.groups;
    const opener = groups
      .flatMap((g: { file: Drawn }) => elements(g.file))
      .find((e: Drawn) => e.props["aria-label"] === label);
    opener.props.onClick();
    dismiss();
    assert.deepEqual(focused, [SAY, label]);
    assert.equal(sent.length, before);
  });

  it("lets either answer be changed, without losing it first", async () => {
    const { page, sent, press, change, asked, answer, last } =
      await open(first);
    await press(SAY);
    await answer(isNew("1"));
    const before = sent.length;
    assert.ok(change("a.csv"));
    const now = asked();
    assert.equal(now.draft.source.name, "a.csv");
    assert.equal(now.needed, false);
    assert.deepEqual(now.systems, [{ key: "1", files: ["b.csv"] }]);
    one(page.tree(), "SourceQuestion").props.onClose();
    page.tree();
    await tick();
    assert.equal(sent.length, before);
    assert.ok(hasButton(page, "Import 1 asset"));
    change("a.csv");
    // The preview is there still, but an open correction holds the import.
    assert.equal(button(page.tree(), "Import 1 asset").props.disabled, true);
    await answer(isNew(asked().fresh));
    assert.deepEqual(last(), [
      { continues: null, system: "2" },
      { continues: null, system: "1" },
    ]);
  });
});

it("files Hum took as one new system unasked can be told apart", async () => {
  const together = ["a.csv", "b.csv"];
  const { page, change, asked, answer, last } = await open((sources) =>
    sources[0]?.system === undefined
      ? preview(
          together.map((source) => ({
            source,
            kinds: ["asset"],
            continues: null,
            files: together,
          })),
        )
      : preview(),
  );
  assert.deepEqual(last(), [{}, {}]);
  assert.match(whole(page), /From a system new to Hum, the same as b\.csv/);
  assert.ok(change("b.csv"));
  const { systems, fresh } = asked();
  assert.deepEqual(systems, [{ key: "1", files: ["a.csv"] }]);
  await answer(isNew(fresh));
  assert.deepEqual(last(), [
    { continues: null, system: "1" },
    { continues: null, system: "2" },
  ]);
});

it("a first file by itself asks nothing, and has nothing to change", async () => {
  const { page, change } = await open(
    () =>
      preview([
        { source: "a.csv", kinds: ["asset"], continues: null, files: [] },
      ]),
    { files: ["a.csv"] },
  );
  assert.ok(hasButton(page, "Import 1 asset"));
  assert.ok(!hasButton(page, SAY));
  assert.match(text(page.tree()), /From a system new to Hum/);
  assert.equal(change("a.csv"), false);
});

describe("a later file", () => {
  const later =
    (could_be: ImportSourceOption[], suggested: ImportSourceOption | null) =>
    ([source]: Source[]) =>
      source?.continues === undefined
        ? needed(question("a.csv", could_be, suggested))
        : source.continues === null
          ? preview()
          : preview([
              {
                source: "a.csv",
                kinds: ["asset"],
                continues: {
                  import: { id: ONE, number: 1 },
                  file: source.continues_file ?? null,
                },
                files: ["north.csv", "north-may.csv"],
              },
            ]);
  const alone = { files: ["a.csv"] };

  it("shows the suggestion, and nothing it changes, before the Admin confirms", async () => {
    const { page, press, asked, answer, last } = await open(
      later([SOUTH, NORTH], NORTH),
      alone,
    );
    assert.deepEqual(last(), [{}]);
    const drawn = text(page.tree());
    assert.match(drawn, /match north\.csv from Import 1, so Hum suggests/);
    assert.doesNotMatch(drawn, /Continues/);
    assert.ok(!hasButton(page, "Import 1 asset"));
    await press(SAY);
    // It stands first, wherever Hum listed it.
    assert.deepEqual(asked().options, [NORTH, SOUTH]);
    assert.equal(asked().suggested, asked().options[0]);
    await answer({ continues: NORTH });
    assert.deepEqual(last(), [{ continues: ONE, continues_file: "north.csv" }]);
    assert.match(text(page.tree()), /Continues north\.csv from Import 1/);
  });

  it("a system new to Hum with columns Hum knows is never shown as a refresh", async () => {
    const { page, press, asked, answer, last } = await open(
      ([source]) =>
        source?.continues === undefined
          ? needed(question("a.csv", [NORTH], NORTH))
          : preview(
              [
                {
                  source: "a.csv",
                  kinds: ["asset"],
                  continues: null,
                  files: ["a.csv"],
                },
              ],
              [outcome(source.continues === null ? "new" : "refreshed")],
            ),
      alone,
    );
    const before = text(page.tree());
    assert.doesNotMatch(before, /Refreshed|Continues/);
    assert.ok(!hasButton(page, "Import 1 asset"));
    await press(SAY);
    await answer(isNew(asked().fresh));
    assert.deepEqual(last(), [{ continues: null, system: "1" }]);
    assert.ok(hasButton(page, "Import 1 asset"));
    const drawn = whole(page);
    assert.match(drawn, /1 new asset comes in\./);
    assert.match(drawn, /From a system new to Hum/);
    assert.doesNotMatch(drawn, /will be refreshed|Continues/);
  });

  it("never names the import alone when it can't tell its files apart", async () => {
    const { page, press, asked, answer, last } = await open(
      later([NORTH, SOUTH, ALL], null),
      alone,
    );
    assert.match(text(page.tree()), /match more than one earlier file/);
    await press(SAY);
    assert.equal(asked().suggested, null);
    // Null is an answer of its own: not the same as leaving the file out.
    await answer({ continues: ALL });
    assert.deepEqual(last(), [{ continues: ONE, continues_file: null }]);
  });

  it("another system drops the confirmed ID column and the old preview", async () => {
    const { page, press, change, asked, answer, last, sent } = await open(
      ([source]) =>
        source?.continues === undefined
          ? needed(question("a.csv", [NORTH, SOUTH], NORTH))
          : source.continues_file === "north.csv" &&
              source.confirmed_id_column === undefined
            ? {
                status: 409,
                body: {
                  error: "identifier_unconfirmed",
                  batch: 1,
                  heading: "Asset ID",
                  value: "7",
                  source: "a.csv",
                  kind: "asset",
                },
              }
            : preview(),
      { ...alone, narrow: true },
    );
    await press(SAY);
    await answer({ continues: NORTH });
    await press("Check the ID column");
    const same = one(page.tree(), "SameIdsQuestion").props;
    assert.equal(same.continues.file, "north.csv");
    same.onConfirm();
    page.tree();
    await tick();
    assert.equal(sent.at(-1)?.[0]?.confirmed_id_column, 0);
    assert.ok(hasButton(page, "Import 1 asset"));
    assert.ok(change("a.csv"));
    assert.equal(asked().needed, false);
    one(page.tree(), "SourceQuestion").props.onConfirm({ continues: SOUTH });
    // Before Hum answers, the old preview is gone.
    assert.ok(!hasButton(page, "Import 1 asset"));
    await tick();
    assert.deepEqual(last(), [{ continues: ONE, continues_file: "south.csv" }]);
    assert.ok(!("confirmed_id_column" in (sent.at(-1)?.[0] ?? {})));
    change("a.csv");
    await answer({ continues: NORTH });
    assert.ok(!("confirmed_id_column" in (sent.at(-1)?.[0] ?? {})));
    assert.ok(hasButton(page, "Check the ID column"));
  });

  it("an answer that stopped working is asked for again, by name", async () => {
    let undone = false;
    const { page, press, change, answer, asked, last } = await open(
      ([source]) =>
        source?.continues === undefined ||
        (undone && source.continues_file === "north.csv")
          ? needed(question("a.csv", undone ? [SOUTH] : [NORTH, SOUTH]))
          : preview(),
      alone,
    );
    await press(SAY);
    await answer({ continues: SOUTH });
    undone = true;
    change("a.csv");
    await answer({ continues: NORTH });
    assert.match(
      text(page.tree()),
      /can’t use what you said about a\.csv.*Say again which system/,
    );
    assert.doesNotMatch(text(page.tree()), /Continues north\.csv/);
    await press(SAY);
    assert.equal(asked().needed, true);
    assert.deepEqual(asked().options, [SOUTH]);
    await answer({ continues: SOUTH });
    assert.deepEqual(last(), [{ continues: ONE, continues_file: "south.csv" }]);
  });

  it("asks again when the import itself finds the answer gone", async () => {
    const { page, press, answer } = await open(
      (sources, path) =>
        path.endsWith("/preview")
          ? later([NORTH], NORTH)(sources)
          : needed(question("a.csv", [SOUTH])),
      alone,
    );
    await press(SAY);
    await answer({ continues: NORTH });
    await press("Import 1 asset");
    await one(page.tree(), "Modal").props.onSubmit({ preventDefault() {} });
    await settle(page);
    assert.ok(!has(page, "Modal"));
    assert.ok(hasButton(page, SAY));
    assert.ok(!hasButton(page, "Import 1 asset"));
  });

  it("a file refused beside the wrong one can be pointed at another", async () => {
    const { page, press, asked, answer, last } = await open(
      ([source]) =>
        source?.continues === undefined
          ? needed(question("a.csv", [NORTH, SOUTH]))
          : source.continues_file === "north.csv"
            ? {
                status: 409,
                body: {
                  error: "no_shared_ids",
                  batch: 1,
                  source: "a.csv",
                  kind: "asset",
                },
              }
            : preview(),
      alone,
    );
    await press(SAY);
    await answer({ continues: NORTH });
    assert.match(
      text(page.tree()),
      /shares no old number with north\.csv from Import 1/,
    );
    await press("Change where it’s from");
    assert.equal(asked().needed, false);
    await answer({ continues: SOUTH });
    assert.deepEqual(last(), [{ continues: ONE, continues_file: "south.csv" }]);
  });

  it("an old number another file gave leads to the question, and the right file fixes it", async () => {
    const { page, press, asked, answer, last } = await open(
      ([source]) =>
        source?.continues === undefined
          ? needed(question("a.csv", [NORTH, SOUTH], NORTH))
          : source.continues_file === "south.csv"
            ? preview(undefined, [outcome("refreshed")])
            : preview(undefined, [
                outcome("error", {
                  code: "source_unconfirmed",
                  value: "PR-7",
                  batch: { id: ONE, number: 1 },
                }),
              ]),
      alone,
    );
    await press(SAY);
    await answer({ continues: NORTH });
    const link = elements(page.tree()).find(
      (e) =>
        e.type === "button" &&
        text(e).includes("a.csv · Change where it’s from"),
    );
    assert.ok(link);
    assert.ok(!hasButton(page, "Import 1 asset"));
    link.props.onClick();
    assert.equal(asked().needed, false);
    await answer({ continues: SOUTH });
    assert.deepEqual(last(), [{ continues: ONE, continues_file: "south.csv" }]);
    assert.ok(hasButton(page, "Import 1 asset"));
    assert.doesNotMatch(text(page.tree()), /Change where it’s from/);
  });

  it("a new system beside a file that continues one is allowed", async () => {
    const { press, answer, asked, last } = await open((sources) => {
      const at = sources.findIndex((s) => s.continues === undefined);
      return at < 0
        ? preview()
        : needed(question(["a.csv", "b.csv"][at] ?? "", [NORTH], NORTH));
    });
    await press(SAY);
    await answer({ continues: NORTH });
    await press(SAY);
    await answer(isNew(asked().fresh));
    assert.deepEqual(last(), [
      { continues: ONE, continues_file: "north.csv" },
      { continues: null, system: "1" },
    ]);
  });
});

describe("files that disagree if an old import is one system", () => {
  const NAMES = ["a.csv", "b.csv", "c.csv"];
  /** Asks for every file without an answer, or else for those that disagree. */
  const both = (sources: Source[]) => {
    const names = (which: (s: Source) => boolean) =>
      sources.flatMap((s, i) => (which(s) ? [NAMES[i] ?? ""] : []));
    const old = sources.filter((s) => s.continues === ONE);
    const disagree =
      old.some((s) => s.continues_file === null) &&
      old.some((s) => s.continues_file !== null);
    const open = names(
      (s) =>
        (s.continues === undefined && s.system === undefined) ||
        (disagree && s.continues === ONE),
    );
    return open.length
      ? needed(...open.map((name) => question(name, [NORTH, SOUTH, ALL])))
      : preview();
  };
  const disagreeing = async (narrow = false) => {
    const run = await open(both, { files: NAMES, narrow });
    for (const from of [
      isNew("1"),
      { continues: ALL },
      { continues: SOUTH },
    ] as SourceAnswer[]) {
      await run.press(SAY);
      await run.answer(from);
    }
    return run;
  };
  const NEW = { continues: null, system: "1" };
  const said = (option: ImportSourceOption) => ({
    continues: ONE,
    continues_file: option.file,
  });

  for (const [what, first, second] of [
    ["the first is kept and the second changed", ALL, ALL],
    ["the second is kept and the first changed", NORTH, SOUTH],
    ["both are changed", SOUTH, NORTH],
  ] as const)
    it(`asks both again: ${what}`, async () => {
      const { page, press, asked, answer, last } = await disagreeing();
      // Neither old answer goes on, and the other file's stays.
      assert.deepEqual(last(), [NEW, {}, {}]);
      assert.ok(!hasButton(page, "Import 1 asset"));
      const drawn = text(page.tree());
      assert.match(
        drawn,
        /what you said about b\.csv You said both that all files from Import 1 are one system and that they aren’t\./,
      );
      assert.doesNotMatch(drawn, /an undo/);
      await press(SAY);
      assert.equal(asked().draft.source.name, "b.csv");
      assert.equal(asked().needed, true);
      await answer({ continues: first });
      assert.deepEqual(last(), [NEW, said(first), {}]);
      assert.ok(!hasButton(page, "Import 1 asset"));
      await press(SAY);
      assert.equal(asked().draft.source.name, "c.csv");
      assert.equal(asked().needed, true);
      await answer({ continues: second });
      assert.deepEqual(last(), [NEW, said(first), said(second)]);
      assert.ok(hasButton(page, "Import 1 asset"));
      assert.ok(!hasButton(page, SAY));
    });

  it("asks both again however often they disagree", async () => {
    const { press, answer, asked, last } = await disagreeing(true);
    await press(SAY);
    await answer({ continues: ALL });
    await press(SAY);
    await answer({ continues: SOUTH });
    assert.deepEqual(last(), [NEW, {}, {}]);
    await press(SAY);
    assert.equal(asked().draft.source.name, "b.csv");
  });

  it("takes back a confirmed ID column with its answer, and nothing else", () => {
    const draft = (name: string, from?: SourceAnswer) =>
      ({ source: { name }, matches: [], from }) as unknown as Draft;
    const confirmed = { column: 0, was: "Tag" };
    const drafts = [
      draft("a.csv", { continues: ALL, confirmed }),
      draft("b.csv", { continues: SOUTH, confirmed }),
      draft("c.csv"),
      draft("d.csv", { continues: NORTH, confirmed }),
    ];
    const ask = (...names: string[]) =>
      takeBack(
        drafts,
        names.map((name) => question(name)),
      );
    const [a, b, c, d] = ask("a.csv", "b.csv", "c.csv");
    for (const lost of [a, b]) {
      assert.equal(lost?.from, undefined);
      assert.deepEqual(lost?.lost, { disagree: 1 });
    }
    assert.equal(c, drafts[2]);
    assert.equal(d, drafts[3]);
    // One answer that stopped working contradicts nothing.
    assert.deepEqual(ask("b.csv")[1]?.lost, { disagree: null });
    // Nothing said yet leaves the same files, so a last answer keeps its Undo.
    assert.equal(ask("c.csv"), drafts);
  });
});

describe("why a record isn't taken for one another file gave", () => {
  const link = (
    field: "location" | "parent",
    value: string,
    ...matches: ImportRef[]
  ): ImportReason => ({ code: "ambiguous", field, value, matches });
  const code = (value: string): ImportRef => ({ by: "code", value });

  it("names Hum's record and its import, and claims no other system", () => {
    const reason: ImportReason = {
      code: "source_unconfirmed",
      value: "LOC-0007",
      batch: { id: ONE, number: 4 },
    };
    for (const kind of ["location", "asset"] as const) {
      const said = importReason(reason, kind);
      assert.equal(
        said,
        "LOC-0007 from Import 4 has this old number. If it’s the same record, check which file this one continues.",
      );
      // LOC-0007 is Hum's code, never the old number.
      assert.doesNotMatch(said, /old number is|another|system/);
    }
    assert.equal(importReasonParts(reason, "asset").value, "LOC-0007");
  });

  it("a lone match in Hum is offered by its code, not taken", () => {
    const reason = link("location", "L2", code("LOC-0006"));
    assert.equal(
      importReason(reason, "asset"),
      "Location “L2” only matches LOC-0006, maybe from another system. If you mean it, use its Hum code.",
    );
    assert.deepEqual(importReasonParts(reason, "asset"), {
      before: "Location “",
      value: "L2",
      after:
        "” only matches LOC-0006, maybe from another system. If you mean it, use its Hum code.",
    });
    assert.match(
      importReason(link("parent", "Press", code("AST-0009")), "asset"),
      /^Parent asset “Press” only matches AST-0009, maybe/,
    );
    assert.match(
      importReason(link("parent", "Hall", code("LOC-0009")), "location"),
      /^Parent location “Hall” only matches LOC-0009, maybe/,
    );
  });

  it("a lone match in the same files is its file and row, with no code yet", () => {
    const row: ImportRef = { by: "row", value: 3, source: "x-locations.csv" };
    const reason = link("location", "K9", row);
    const said = importReason(reason, "asset");
    assert.equal(
      said,
      "Location “K9” only matches x-locations.csv · row 3, maybe from another system. If you mean it, import it, then use its Hum code.",
    );
    assert.doesNotMatch(said, /LOC-/);
    assert.equal(importReasonParts(reason, "asset").value, "K9");
  });

  it("several matches are all named, with the way out where one has a code", () => {
    const row: ImportRef = { by: "row", value: 3, source: "x-locations.csv" };
    const both = link("location", "K2", code("LOC-0006"), code("LOC-0011"));
    assert.equal(
      importReason(both, "asset"),
      "Location “K2” could be LOC-0006 or LOC-0011. If you mean one in Hum, use its Hum code.",
    );
    assert.equal(importReasonParts(both, "asset").value, "K2");
    assert.equal(
      importReason(link("location", "K2", row, code("LOC-0006")), "asset"),
      "Location “K2” could be x-locations.csv · row 3 or LOC-0006. If you mean one in Hum, use its Hum code.",
    );
    assert.equal(
      importReason(link("location", "K2", row, { ...row, value: 4 }), "asset"),
      "Location “K2” could be x-locations.csv · row 3 or x-locations.csv · row 4.",
    );
  });
});

describe("Which system is it from?", () => {
  const drawn = (choices: Partial<SourceChoices>, needed = true) => {
    const said: unknown[] = [];
    const page = mount(SourceQuestion as Drawn["type"], {
      choices: {
        draft: { source: { name: "a.csv" }, ...choices.draft },
        kind: "asset",
        options: [],
        suggested: null,
        systems: [],
        fresh: "9",
        lead: [],
        ...choices,
      },
      needed,
      past: [],
      when: () => "",
      onConfirm: (from: unknown) => said.push(from),
      onClose: () => said.push("closed"),
    });
    const frame = () => {
      const { type, props } = one(page.tree(), "Question");
      return mount(type as Drawn["type"], props).tree();
    };
    const pick = (value: string) =>
      one(page.tree(), "RadioGroup").props.onChange(value);
    const values = () =>
      elements(page.tree())
        .filter((e) => nameOf(e) === "Radio")
        .map((e) => e.props.value);
    const submit = () =>
      one(frame(), "form").props.onSubmit({ preventDefault() {} });
    const off = () =>
      elements(frame()).find((e) => e.props.type === "submit")?.props.disabled;
    const value = () => one(page.tree(), "RadioGroup").props.value;
    const key = (name: string) =>
      one(frame(), "form").props.onKeyDown({ key: name, preventDefault() {} });
    return { page, said, pick, values, submit, off, value, key };
  };

  it("starts the replacement question at the top only when it opens", () => {
    const { page } = drawn({ options: [NORTH, SOUTH] });
    const { type, props } = one(page.tree(), "Question");
    const narrow = { scrollTop: 176 };
    const focused: number[] = [];
    const question = mount(type as Drawn["type"], props, (element) => {
      if (element.type !== "h2") return null;
      return {
        closest: (selector: string) =>
          selector === ".import-narrow" ? narrow : null,
        focus(options?: FocusOptions) {
          assert.ok(options?.preventScroll);
          focused.push(narrow.scrollTop);
        },
      };
    });
    question.tree();
    narrow.scrollTop = 80;
    question.update({ ...props, ready: true });
    question.tree();
    assert.deepEqual(focused, [0]);
    assert.equal(narrow.scrollTop, 80);
  });

  it("leaves focus scrolling alone for a floating question", () => {
    const { page } = drawn({ options: [NORTH, SOUTH] });
    const { type, props } = one(page.tree(), "Question");
    let revealed = false;
    mount(type as Drawn["type"], props, (element) => {
      if (element.type !== "h2") return null;
      return {
        closest: () => null,
        focus(options?: FocusOptions) {
          revealed = !options?.preventScroll;
        },
      };
    }).tree();
    assert.ok(revealed);
  });

  it("chooses nothing for the Admin where Hum can't tell", () => {
    const q = drawn({ options: [NORTH, SOUTH, ALL] });
    assert.equal(q.value(), null);
    assert.equal(q.off(), true);
    q.submit();
    assert.deepEqual(q.said, []);
    const [, south, , another] = q.values();
    q.pick(south);
    q.submit();
    q.pick(another);
    q.submit();
    assert.deepEqual(q.said, [
      { continues: SOUTH },
      { continues: null, system: "9" },
    ]);
  });

  it("has the suggestion chosen, and only confirming it says so", () => {
    const q = drawn({ options: [NORTH, SOUTH], suggested: NORTH });
    assert.equal(q.value(), q.values()[0]);
    assert.deepEqual(q.said, []);
    q.submit();
    assert.deepEqual(q.said, [{ continues: NORTH }]);
  });

  it("closes on the answer it already has, which keeps what follows from it", () => {
    const draft = {
      source: { name: "a.csv" },
      from: { continues: NORTH, confirmed: { column: 0, was: "ID" } },
    } as unknown as SourceChoices["draft"];
    const q = drawn({ draft, options: [NORTH, SOUTH] }, false);
    assert.equal(q.value(), q.values()[0]);
    q.submit();
    q.key("Escape");
    assert.deepEqual(q.said, ["closed", "closed"]);
    // Asked because that answer failed, it starts empty.
    assert.equal(drawn({ draft, options: [NORTH, SOUTH] }).value(), null);
  });

  it("two first files get a plain question, and what each answer does", () => {
    const q = drawn({
      systems: [{ key: "1", files: ["b.csv"] }],
      fresh: "2",
      lead: ["b.csv"],
    });
    assert.equal(
      one(q.page.tree(), "Question").props.title,
      "Is a.csv from the same system as b.csv?",
    );
    assert.equal(q.value(), null);
    const [same, other] = q.values();
    q.pick(same);
    q.submit();
    q.pick(other);
    q.submit();
    assert.deepEqual(q.said, [
      { continues: null, system: "1" },
      { continues: null, system: "2" },
    ]);
  });
});

it("names a system by a file and its import, and all of them only when that is meant", () => {
  const name = (option: ImportSourceOption) =>
    importCopy.origin(option, option.files);
  assert.equal(name(NORTH), "north.csv from Import 1");
  assert.equal(name(system(null, ["old.csv"])), "old.csv from Import 1");
  assert.equal(name(ALL), "all files from Import 1");
  assert.equal(
    importCopy.files(["a", "b", "a", "c", "d", "e"]),
    "a, b, c and 2 more",
  );
});

describe("a reopened report", () => {
  const report = (
    more: Partial<ImportReport>,
    files = ["a.csv", "b.csv"],
  ): string => {
    const outcomes: ImportReport["outcomes"] = [];
    return text(
      mount(ImportReportView as Drawn["type"], {
        report: {
          id: ONE,
          number: 2,
          kind: "asset",
          file_name: "a.csv",
          created_at: "2026-12-26T09:00:00.000Z",
          created_by: "Ada Admin",
          undone: null,
          headers: HEADERS,
          kept: [],
          undo_first: null,
          counts: countImport(outcomes),
          outcomes,
          missing: [],
          sources: files.map((name) => ({
            name,
            sheet: null,
            header_row: 1,
            headers: HEADERS,
            mapping: { kind: "asset", identify: 0, columns: [null, "name"] },
          })),
          ...more,
        },
        siteName: "Plant",
        when: () => "26 Dec",
        undo: null,
        compact: false,
        narrow: true,
        heading: { current: null },
        onNext: () => {},
      }).tree(),
    );
  };

  it("says what each file was read as", () => {
    const words = report({
      read_as: [
        {
          source: "a.csv",
          kinds: ["asset"],
          continues: { import: { id: ONE, number: 1 }, file: "north.csv" },
          files: ["north.csv"],
        },
        {
          source: "b.csv",
          kinds: ["asset"],
          continues: null,
          files: ["b.csv"],
        },
      ],
    });
    assert.match(words, /a\.csv Continues north\.csv from Import 1/);
    assert.match(
      words,
      /b\.csv From a system new to Hum, apart from the other files/,
    );
    assert.doesNotMatch(words, /before Hum asked/);
  });

  it("doesn't guess for an import from before Hum asked", () => {
    assert.match(report({}), /Hum doesn’t know if its files are from one/);
    // One file is only ever from one.
    assert.doesNotMatch(report({}, ["a.csv"]), /before Hum asked/);
  });
});
