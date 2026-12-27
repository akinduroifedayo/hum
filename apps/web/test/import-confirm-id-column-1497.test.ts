import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportOutcome,
  type ImportPreview,
  type ImportSet,
  type ImportSourceOption,
} from "@hum/session";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createImportApi } from "../src/import-api.ts";
import {
  changeDraft,
  type Draft,
  idsAsk,
  requestOf,
  type SourceAnswer,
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
const { SameIdsQuestion } = await import("../src/import/SourceQuestions.tsx");

afterEach(unmountAll);

const FILE = "assets.csv";
const ONE = "1d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1497";
const TWO = "2d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1497";
const THREE = "3d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1497";
const HEADERS = ["Tag No", "Name", "Make"];
const SAY = "Say where it’s from";
const CHECK = "Check the ID column";

type Source = ImportSet["files"][number]["sources"][number];
type Answer = { status: number; body: object };
const no = (error: object, status = 409): Answer => ({ status, body: error });
const option = (id: string, number: number, file: string) => ({
  import: { id, number },
  file,
  files: [file],
  kinds: ["asset" as const],
  fits: false,
});
const FIRST = option(ONE, 1, "old-assets.csv");
const SECOND = option(TWO, 2, "more-assets.csv");
const unclear = (source = FILE) =>
  no({
    error: "sources_needed",
    files: [
      {
        source,
        kinds: ["asset"],
        group: false,
        suggested: null,
        could_be: [FIRST, SECOND],
      },
    ],
  });
const unconfirmed = (source = FILE, kind = "asset") =>
  no({
    error: "identifier_unconfirmed",
    batch: 1,
    heading: "Asset ID",
    value: "A9",
    source,
    kind,
  });

const outcome = (
  source: string,
  at: number,
  result: ImportOutcome["result"],
): ImportOutcome => ({
  kind: "asset",
  origins: [{ source, row: at }],
  rows: [at],
  source_id: `A${at}`,
  name: `Press ${at}`,
  result,
  reason:
    result === "refreshed"
      ? {
          code: "refreshed",
          revived: false,
          differences: [{ field: "make", hum: "Vantor", file: "Quillon" }],
        }
      : null,
  parent: null,
  location: null,
});
const preview = (outcomes: ImportOutcome[]): ImportPreview => ({
  outcomes,
  counts: countImport(outcomes),
  missing: [],
  digest: "d".repeat(64),
});
const CHANGES = preview([
  outcome(FILE, 2, "refreshed"),
  outcome(FILE, 3, "new"),
]);

/** Answers as the server's contract does for one file of a renamed ID column. */
const contract = ([source]: Source[]): Answer =>
  source?.continues === undefined
    ? unclear()
    : source.continues !== null && source.confirmed_id_column === undefined
      ? unconfirmed()
      : { status: 200, body: CHANGES };

const text = (tree: unknown) =>
  renderToStaticMarkup(tree as ReactElement)
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");
const tick = () => new Promise((settled) => setTimeout(settled));

async function open(
  answer: (sources: Source[], path: string) => Answer,
  {
    files = [FILE],
    narrow = false,
    mixed = false,
    headers = HEADERS,
    identify = 0 as number,
    // The other column with values is out, so the ID column can move to it.
    columns = [null, "name", null] as (string | null)[],
  } = {},
) {
  const sent: { path: string; sources: Source[]; body: ImportSet }[] = [];
  const api = createImportApi(async (input, init) => {
    const body = JSON.parse(String(init?.body)) as ImportSet;
    const sources = body.files.flatMap((f) => f.sources);
    const path = String(input);
    sent.push({ path, sources, body });
    const { status, body: reply } = answer(sources, path);
    return Response.json(reply, { status });
  });
  const done: unknown[] = [];
  const page = mount(OpenImport as Drawn["type"], {
    siteId: "site",
    siteName: "Plant",
    supplied: noSupply,
    sets: [
      {
        id: "1",
        name: "Machines",
        updated_at: "",
        headers,
        mappings: mixed
          ? ["location", "asset"].map((kind) => ({ kind, columns, identify }))
          : [{ kind: "asset", columns, identify }],
        ...(mixed && {
          split: {
            column: 2,
            choices: [
              { value: "Quillon", kind: "location" },
              { value: "Orrin", kind: "asset" },
            ],
          },
        }),
      },
    ],
    past: [
      {
        id: ONE,
        number: 1,
        file_name: "old-assets.csv",
        created_at: "2026-12-01T09:00:00.000Z",
        created_by: "Ada Admin",
      },
    ],
    when: () => "1 Dec",
    open: {
      issues: [],
      items: files.map((name) => ({
        upload: { file_name: name, file: "" },
        source: {
          name,
          sheet: null,
          rows: [
            { row: 1, cells: headers },
            { row: 2, cells: ["A2", "Press 2", "Quillon"] },
            { row: 3, cells: ["A9", "Press 3", "Orrin"] },
          ],
        },
      })),
    },
    api,
    online: true,
    compact: false,
    narrow,
    heading: { current: null },
    onDone: (...args: unknown[]) => done.push(args),
    onAnother: () => {},
    onLost: () => {},
  });
  page.tree();
  await tick();
  const press = async (label: string) => {
    button(page.tree(), label).props.onClick();
    page.tree();
    await tick();
  };
  const from = async (continues: typeof FIRST | null) => {
    await press(SAY);
    one(page.tree(), "SourceQuestion").props.onConfirm(
      continues ? { continues } : { continues, system: "1" },
    );
    page.tree();
    await tick();
  };
  const same = async () => {
    await press(CHECK);
    one(page.tree(), "SameIdsQuestion").props.onConfirm();
    page.tree();
    await tick();
  };
  const last = () => sent.at(-1)?.sources ?? [];
  return { page, sent, done, press, from, same, last };
}
const has = (page: Mounted, name: string) =>
  elements(page.tree()).some((e) => nameOf(e) === name);
const hasButton = (page: Mounted, label: string) =>
  elements(page.tree()).some(
    (e) => e.type === "button" && e.props.children === label,
  );
const answersOf = (sources: Source[]) =>
  sources.map(({ continues, confirmed_id_column }) => ({
    continues,
    confirmed_id_column,
  }));
const KEPT = { continues: ONE, confirmed_id_column: undefined };
const NOTHING = { continues: undefined, confirmed_id_column: undefined };

describe("a renamed ID column (#1497)", () => {
  it("needs the import, then the confirmation, then the import itself", async () => {
    const run = await open((sources, path) =>
      path.endsWith("/preview")
        ? contract(sources)
        : { status: 201, body: REPORT },
    );
    const { page, sent, from, same, last } = run;
    assert.deepEqual(answersOf(last()), [NOTHING]);
    assert.match(text(page.tree()), /Where is assets\.csv from\?/);
    assert.ok(!hasButton(page, CHECK), "the column isn't asked about first");

    await from(FIRST);
    assert.deepEqual(answersOf(last()), [
      { continues: ONE, confirmed_id_column: undefined },
    ]);
    assert.ok(!("confirmed_id_column" in (last()[0] ?? {})));
    assert.ok(!hasButton(page, SAY));
    assert.match(text(page.tree()), /Asset ID.*A9/);

    await same();
    // The whole request, as it goes over the wire.
    assert.deepEqual(sent.at(-1)?.body, {
      files: [
        {
          file_name: FILE,
          file: "",
          sources: [
            {
              sheet: null,
              header_row: 1,
              continues: ONE,
              continues_file: "old-assets.csv",
              confirmed_id_column: 0,
              mappings: [
                { kind: "asset", identify: 0, columns: [null, "name", null] },
              ],
            },
          ],
        },
      ],
    });
    // The changes show, and nothing was imported.
    one(page.tree(), "Tabs").props.onSelectionChange("whole");
    const drawn = text(page.tree());
    assert.match(drawn, /1 new asset comes in\. 1 asset will be refreshed\./);
    assert.match(drawn, /Continues old-assets\.csv from Import 1/);
    assert.match(drawn, /Tag No holds the IDs of Asset ID/);
    assert.ok(sent.every(({ path }) => path.endsWith("/preview")));
    assert.equal(run.done.length, 0);

    // The import is a step of its own, with the same answers.
    await run.press("Import 2 assets");
    assert.ok(sent.every(({ path }) => path.endsWith("/preview")));
    await one(page.tree(), "Modal").props.onSubmit({ preventDefault() {} });
    const ran = sent.at(-1);
    assert.ok(ran);
    assert.ok(ran.path.endsWith("/imports"));
    assert.deepEqual(answersOf(ran.sources), [
      { continues: ONE, confirmed_id_column: 0 },
    ]);
    assert.equal(
      (ran.body as unknown as { digest: string }).digest,
      CHANGES.digest,
    );
    assert.equal(run.done.length, 1);
  });

  it("closing either question sends and keeps nothing", async () => {
    const { page, sent, press, from } = await open(contract);
    await press(SAY);
    one(page.tree(), "SourceQuestion").props.onClose();
    page.tree();
    await tick();
    assert.equal(sent.length, 1);
    assert.ok(!has(page, "SourceQuestion"));
    await from(FIRST);
    await press(CHECK);
    one(page.tree(), "SameIdsQuestion").props.onClose();
    page.tree();
    await tick();
    assert.equal(sent.length, 2);
    assert.ok(!has(page, "SameIdsQuestion"));
    assert.ok(hasButton(page, CHECK));
    assert.doesNotMatch(text(page.tree()), /holds the IDs of/);
  });

  it("a system new to Hum is null, and asks nothing about the column", async () => {
    const { page, from, last } = await open(contract);
    await from(null);
    assert.equal(last()[0]?.continues, null);
    assert.ok(!("confirmed_id_column" in (last()[0] ?? {})));
    assert.match(text(page.tree()), /From a system new to Hum/);
    assert.ok(hasButton(page, "Import 2 assets"));
  });

  it("works in the narrow layout", async () => {
    const { page, from, same, last } = await open(contract, { narrow: true });
    await from(FIRST);
    await same();
    assert.deepEqual(answersOf(last()), [
      { continues: ONE, confirmed_id_column: 0 },
    ]);
    assert.ok(hasButton(page, "Import 2 assets"));
  });

  describe("goes once what it was about changes", () => {
    const confirmed = async () => {
      // Narrow, where the columns are drawn as a list.
      const run = await open(contract, { narrow: true });
      await run.from(FIRST);
      await run.same();
      assert.equal(run.last()[0]?.confirmed_id_column, 0);
      return run;
    };
    const pick = async (page: Mounted, column: string, value: string) => {
      const select = elements(page.tree()).find(
        (e) => nameOf(e) === "Select" && e.props["aria-label"] === column,
      );
      assert.ok(select, `a list for ${column}`);
      select.props.onChange({ target: { value } });
      page.tree();
      await tick();
    };
    const columnSelect = (page: Mounted) =>
      elements(page.tree())
        .filter((e) => nameOf(e) === "Select")
        .map((e) => String(e.props["aria-label"]))
        .find((label) => label.includes("Make")) ?? "";

    it("the ID column, there and back", async () => {
      const { page, last } = await confirmed();
      const identify = async (column: number) => {
        const head = elements(page.tree()).find(
          (e) => e.props.className === "import-head-button",
        );
        assert.ok(head, "the old number's head");
        head.props.onClick();
        one(page.tree(), "IdentifyQuestion").props.onConfirm(column);
        page.tree();
        await tick();
      };
      await identify(2);
      // The column it leaves needs an answer of its own again.
      await pick(
        page,
        columnSelect(page).replace("Make", "Tag No"),
        "left_out",
      );
      assert.equal(last()[0]?.mappings[0]?.identify, 2);
      assert.deepEqual(answersOf(last()), [KEPT]);
      await identify(0);
      await pick(page, columnSelect(page), "left_out");
      assert.equal(last()[0]?.mappings[0]?.identify, 0);
      assert.deepEqual(answersOf(last()), [KEPT]);
      assert.ok(hasButton(page, CHECK));
    });

    it("another column, there and back", async () => {
      const { page, last } = await confirmed();
      const make = columnSelect(page);
      await pick(page, make, "asset.make");
      assert.deepEqual(answersOf(last()), [KEPT]);
      await pick(page, make, "left_out");
      assert.deepEqual(answersOf(last()), [KEPT]);
    });

    it("the saved matches, chosen again", async () => {
      const { page, last } = await confirmed();
      await pick(page, "Saved matches", "1");
      assert.deepEqual(answersOf(last()), [KEPT]);
    });

    it("the file it continues, there and back", async () => {
      const { page, sent, last } = await confirmed();
      const change = async (continues: typeof FIRST) => {
        const before = sent.length;
        elements(page.tree())
          .find(
            (e) => e.props["aria-label"] === "Change where assets.csv is from",
          )
          ?.props.onClick();
        const { props } = one(page.tree(), "SourceQuestion");
        // Opening it takes nothing back.
        assert.equal(sent.length, before);
        props.onConfirm({ continues });
        page.tree();
        await tick();
      };
      await change(SECOND);
      assert.deepEqual(answersOf(last()), [
        { continues: TWO, confirmed_id_column: undefined },
      ]);
      await change(FIRST);
      assert.deepEqual(answersOf(last()), [KEPT]);
      assert.ok(hasButton(page, CHECK));
    });
  });

  describe("overrides nothing else", () => {
    for (const [error, words] of [
      [
        { error: "no_shared_ids", batch: 1 },
        /shares no old number with old-assets\.csv from Import 1/,
      ],
      [
        { error: "identified_by_other_column", batch: 1, column: 2 },
        /used Make to identify/,
      ],
      [{ error: "imported_without_ids", batch: 1 }, /no identifying column/],
    ] as const)
      it(`${error.error} still refuses the file, by name`, async () => {
        const { page, from } = await open(([source]) =>
          source?.continues === undefined
            ? unclear()
            : no({ ...error, source: FILE, kind: "asset" }),
        );
        await from(FIRST);
        const drawn = text(page.tree());
        assert.match(drawn, words);
        assert.match(drawn, /assets\.csv/);
        assert.ok(!hasButton(page, CHECK));
        assert.ok(!hasButton(page, "Import 2 assets"));
        assert.ok(
          elements(page.tree()).some(
            (e) => e.props["aria-label"] === "Change where assets.csv is from",
          ),
          "another import can still be chosen",
        );
      });

    it("a second kind with its own ID column isn't asked for over the first", async () => {
      const { page, from, same } = await open(([source]) =>
        source?.continues === undefined ? unclear() : unconfirmed(),
      );
      await from(FIRST);
      await same();
      assert.ok(!hasButton(page, CHECK));
      assert.match(text(page.tree()), /Leave one kind of record out/);
    });
  });

  it("an answer Hum can't use any more is taken back, and asked again", async () => {
    let undone = false;
    const { page, from, same, press, last } = await open((sources) =>
      undone && sources.some((s) => s.continues !== undefined)
        ? no({ error: "bad_request" }, 400)
        : contract(sources),
    );
    await from(FIRST);
    undone = true;
    await same();
    const drawn = text(page.tree());
    assert.match(drawn, /can’t use what you said about assets\.csv/);
    assert.ok(!hasButton(page, "Import 2 assets"));
    undone = false;
    await press("Choose again");
    assert.deepEqual(answersOf(last()), [NOTHING]);
    assert.ok(hasButton(page, SAY));
  });

  it("a refusal of the import itself asks again, and nothing came in", async () => {
    const run = await open((sources, path) =>
      path.endsWith("/preview")
        ? contract(sources)
        : no({ error: "bad_request" }, 400),
    );
    await run.from(FIRST);
    await run.same();
    await run.press("Import 2 assets");
    await one(run.page.tree(), "Modal").props.onSubmit({ preventDefault() {} });
    assert.equal(run.done.length, 0);
    assert.ok(hasButton(run.page, "Choose again"));
  });

  describe("two files", () => {
    const files = ["a.csv", "b.csv"];
    it("each has its own answer, and the refusal names the file", async () => {
      const { page, from, same, last } = await open(
        (sources) => {
          const at = sources.findIndex(
            (s) => s.confirmed_id_column === undefined,
          );
          const file = files[at];
          if (!file) return { status: 200, body: CHANGES };
          return sources[at]?.continues === undefined
            ? unclear(file)
            : unconfirmed(file);
        },
        { files },
      );
      await from(FIRST);
      await same();
      assert.deepEqual(answersOf(last()), [
        { continues: ONE, confirmed_id_column: 0 },
        NOTHING,
      ]);
      assert.match(text(page.tree()), /Where is b\.csv from\?/);
      await from(FIRST);
      assert.match(text(page.tree()), /b\.csv needs its ID column checked/);
      await same();
      assert.deepEqual(answersOf(last()), [
        { continues: ONE, confirmed_id_column: 0 },
        { continues: ONE, confirmed_id_column: 0 },
      ]);
    });
  });
});

/** What the question's own frame draws: its form, buttons and answers. */
const framed = (page: Mounted) => {
  const { type, props } = one(page.tree(), "Question");
  return mount(type as Drawn["type"], props).tree();
};

it("binds an answer to its own sheet of a workbook", () => {
  const upload = { file_name: "plant.xlsx", file: "" };
  const sheet = (name: string, from?: SourceAnswer): Draft => ({
    upload,
    from,
    source: { name: `plant.xlsx › ${name}`, sheet: name, rows: [] },
    table: { header_row: 1, headers: HEADERS, rows: [] },
    matches: [
      { kind: "asset", columns: ["left_out", "name", "left_out"], identify: 0 },
    ],
  });
  const drafts = [
    sheet("East", { continues: FIRST, confirmed: { column: 0, was: "ID" } }),
    sheet("West", { continues: null, system: "1" }),
    sheet("North"),
  ];
  const sent = (now: Draft[]) =>
    answersOf(requestOf(now)?.files.flatMap((f) => f.sources) ?? []);
  const east = { continues: ONE, confirmed_id_column: 0 };
  const west = { continues: null, confirmed_id_column: undefined };
  assert.deepEqual(sent(drafts), [east, west, NOTHING]);
  const [first, second] = drafts;
  assert.ok(first && second);
  // Changing one sheet leaves the other's answer, and its own never comes back.
  assert.deepEqual(sent(changeDraft(drafts, first, { ...first })), [
    KEPT,
    west,
    NOTHING,
  ]);
  // Another header row makes it another file to Hum.
  const table = { header_row: 2, headers: HEADERS, rows: [] };
  assert.deepEqual(sent(changeDraft(drafts, second, { table })), [
    east,
    NOTHING,
    NOTHING,
  ]);
});

describe("a system whose ID column was renamed before", () => {
  // Import 1 brought two systems, 2 went on with one, and 3 renamed its column.
  const OTHER = option(ONE, 1, "x-assets.csv");
  const JUNE = option(TWO, 2, "y-june.csv");
  const RENAMED = option(THREE, 3, "y-renamed.csv");
  const renamedAgain = (could_be: ImportSourceOption[], batch: number) =>
    open(([source]) =>
      source?.continues === undefined
        ? no({
            error: "sources_needed",
            files: [
              {
                source: FILE,
                kinds: ["asset"],
                group: true,
                suggested: null,
                could_be,
              },
            ],
          })
        : no({
            error: "identifier_unconfirmed",
            batch,
            heading: "Nr",
            value: "A9",
            source: FILE,
            kind: "asset",
          }),
    );
  /** What the Admin reads: the refusal, then each fact of the question. */
  const read = async (could_be: ImportSourceOption[], batch: number) => {
    const { page, press, last } = await renamedAgain(could_be, batch);
    await press(SAY);
    const { options } = one(page.tree(), "SourceQuestion").props.choices;
    const [newest] = could_be;
    assert.ok(newest);
    one(page.tree(), "SourceQuestion").props.onConfirm({ continues: newest });
    page.tree();
    await tick();
    const refusal = text(page.tree());
    await press(CHECK);
    const { type, props } = one(page.tree(), "SameIdsQuestion");
    const asked = mount(type as Drawn["type"], props).tree();
    const facts = elements(asked).flatMap((e) =>
      e.type === "dt" || e.type === "dd" ? [text(e).trim()] : [],
    );
    return { options, refusal, facts, sent: last()[0] };
  };

  it("names the latest file and the latest column, not the first", async () => {
    const { options, refusal, facts, sent } = await read([RENAMED, OTHER], 3);
    // Each file of the joint import is a choice of its own.
    assert.deepEqual(options, [RENAMED, OTHER]);
    assert.deepEqual(
      [sent?.continues, sent?.continues_file],
      [THREE, "y-renamed.csv"],
    );
    assert.match(refusal, /used Nr to identify each record/);
    assert.deepEqual(facts.slice(0, 4), [
      "File it continues",
      "y-renamed.csv from Import 3",
      "ID column until now",
      "Nr",
    ]);
  });

  // The refusal's `batch` is the import the Admin named, and its `heading` is
  // from the system's latest file, which can be another import's.
  it("never says which import the column is from, as Hum isn't told", async () => {
    const { refusal, facts } = await read([JUNE, OTHER], 2);
    assert.deepEqual(facts.slice(0, 4), [
      "File it continues",
      "y-june.csv from Import 2",
      "ID column until now",
      "Nr",
    ]);
    const another = await read([JUNE, OTHER], 99);
    assert.deepEqual([another.refusal, another.facts], [refusal, facts]);
  });
});

describe("Does it hold the same IDs?", () => {
  const drawn = (headers = HEADERS, heading = "Asset ID") => {
    const said: string[] = [];
    const page = mount(SameIdsQuestion as Drawn["type"], {
      file: FILE,
      table: {
        header_row: 1,
        headers,
        rows: [{ row: 2, cells: ["A2", "Press", "Quillon"] }],
      },
      column: 0,
      continues: FIRST,
      heading,
      value: "A9",
      onConfirm: () => said.push("confirmed"),
      onClose: () => said.push("closed"),
    });
    const submit = () =>
      one(framed(page), "form").props.onSubmit({ preventDefault() {} });
    return { page, said, submit };
  };
  const off = (page: Mounted) =>
    elements(framed(page)).find((e) => e.props.type === "submit")?.props
      .disabled;

  it("shows both names and waits for a tick that starts empty", () => {
    const { page, said, submit } = drawn();
    const words = text(page.tree());
    for (const word of ["Asset ID", "Tag No", "Import 1", FILE, "A2", "A9"])
      assert.ok(words.includes(word), `${word} in ${words}`);
    assert.match(words, /Nothing is imported yet/);
    assert.equal(one(page.tree(), "Checkbox").props.isSelected, false);
    assert.equal(off(page), true);
    submit();
    assert.deepEqual(said, []);
    one(page.tree(), "Checkbox").props.onChange(true);
    assert.equal(off(page), false);
    one(page.tree(), "Checkbox").props.onChange(false);
    assert.equal(off(page), true);
    one(page.tree(), "Checkbox").props.onChange(true);
    submit();
    assert.deepEqual(said, ["confirmed"]);
  });

  it("Cancel and Escape only close it", () => {
    const { page, said } = drawn();
    one(page.tree(), "Checkbox").props.onChange(true);
    button(framed(page), "Cancel").props.onClick();
    one(framed(page), "form").props.onKeyDown({
      key: "Escape",
      preventDefault() {},
    });
    assert.deepEqual(said, ["closed", "closed"]);
  });

  it("names a column that has no name", () => {
    const words = text(drawn(["", "Name", "Make"], "").page.tree());
    assert.match(words, /Column 1/);
    assert.match(words, /a column with no name/);
  });
});

const REPORT = {
  id: TWO,
  number: 2,
  kind: "asset",
  file_name: FILE,
  created_at: "2026-12-26T09:00:00.000Z",
  created_by: "Ada Admin",
  undone: null,
  headers: HEADERS,
  kept: [],
  undo_first: null,
  counts: CHANGES.counts,
  outcomes: CHANGES.outcomes.map((o) => ({
    ...o,
    record_id: null,
    code: null,
    cells: null,
  })),
  missing: [],
};

it("explicit ID confirmation context keeps the selected file apart from the latest heading", async () => {
  const context = "c".repeat(64);
  const run = await open(([s]) =>
    s?.continues === undefined
      ? unclear()
      : s.confirmed_id_column === undefined
        ? no({
            ...unconfirmed().body,
            context,
            previous: { import: SECOND.import, file: SECOND.file },
          })
        : { status: 200, body: CHANGES },
  );
  await run.from(FIRST);
  await run.press(CHECK);
  const { type, props } = one(run.page.tree(), "SameIdsQuestion");
  const facts = text(mount(type as Drawn["type"], props).tree());
  assert.match(facts, /old-assets\.csv from Import 1/);
  assert.match(facts, /more-assets\.csv from Import 2/);
  props.onConfirm();
  run.page.tree();
  await tick();
  const source = run.last()[0];
  assert.deepEqual(
    [source?.continues, source?.continues_file, source?.id_context],
    [ONE, FIRST.file, { asset: context }],
  );
  for (const continues of [SECOND, FIRST]) {
    elements(run.page.tree())
      .find((e) => e.props["aria-label"] === "Change where assets.csv is from")
      ?.props.onClick();
    one(run.page.tree(), "SourceQuestion").props.onConfirm({ continues });
    run.page.tree();
    await tick();
    assert.equal(run.last()[0]?.id_context?.asset, undefined);
    assert.equal(run.last()[0]?.confirmed_id_column, undefined);
    assert.ok(hasButton(run.page, CHECK));
  }
});

it("explicit ID confirmation context for one kind cannot answer for another on the same column", () => {
  const draft: Draft = {
    upload: { file_name: FILE, file: "" },
    source: { name: FILE, sheet: null, rows: [] },
    table: { header_row: 1, headers: HEADERS, rows: [] },
    matches: (["location", "asset"] as const).map((kind) => ({
      kind,
      identify: 0,
      columns: ["left_out", "name", "left_out"],
    })),
    from: {
      continues: FIRST,
      confirmed: {
        column: 0,
        was: "Plot",
        contexts: { location: "a".repeat(64) },
      },
    },
  };
  const next = idsAsk([draft], {
    error: "identifier_unconfirmed",
    source: FILE,
    kind: "asset",
    batch: 1,
    heading: "Unit",
    previous: { import: SECOND.import, file: SECOND.file },
    context: "b".repeat(64),
    value: "A9",
  });
  assert.ok(next);
  assert.equal(next.kind, "asset");
  assert.equal(next.continues, FIRST);
  assert.equal(next.heading, "Unit");
  assert.equal(next.previous?.file, SECOND.file);
  assert.equal(next.context, "b".repeat(64));
});

it("shows only the heading confirmed for the kind on this tab", async () => {
  const location = "a".repeat(64),
    asset = "b".repeat(64);
  const run = await open(
    ([s]) => {
      if (!s?.continues) return unclear();
      if (!s.id_context?.location)
        return no({
          ...unconfirmed(FILE, "location").body,
          context: location,
          heading: "Plot",
        });
      if (!s.id_context.asset)
        return no({ ...unconfirmed().body, context: asset, heading: "Unit" });
      return { status: 200, body: CHANGES };
    },
    { mixed: true },
  );
  await run.from(FIRST);
  await run.same();
  await run.same();
  assert.deepEqual(run.last()[0]?.id_context, { location, asset });
  for (const [kind, heading] of [
    ["location", "Plot"],
    ["asset", "Unit"],
  ]) {
    one(run.page.tree(), "Tabs").props.onSelectionChange(kind);
    assert.match(
      text(run.page.tree()),
      new RegExp("Tag No holds the IDs of " + heading),
    );
  }
});
