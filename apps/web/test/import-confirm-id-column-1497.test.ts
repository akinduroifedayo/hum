import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportOutcome,
  type ImportPreview,
  type ImportSet,
} from "@hum/session";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createImportApi } from "../src/import-api.ts";
import {
  changeDraft,
  type Draft,
  requestOf,
  type SourceAnswer,
} from "../src/import-model.ts";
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
const { SameIdsQuestion, SourceQuestion } = await import(
  "../src/import/SourceQuestions.tsx"
);

afterEach(unmountAll);

const FILE = "assets.csv";
const ONE = "1d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1497";
const TWO = "2d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1497";
const HEADERS = ["Tag No", "Name", "Make"];
const SAY = "Say where it’s from";
const CHECK = "Check the ID column";

type Source = ImportSet["files"][number]["sources"][number];
type Answer = { status: number; body: object };
const no = (error: object, status = 409): Answer => ({ status, body: error });
const unclear = (source = FILE, numbers = [1, 2]) =>
  no({
    error: "source_unclear",
    batches: numbers.map((number) => ({
      id: number === 1 ? ONE : TWO,
      number,
    })),
    source,
    kind: "asset",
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
    sets: [
      {
        id: "1",
        name: "Machines",
        updated_at: "",
        headers,
        mappings: [{ kind: "asset", columns, identify }],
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
  const from = async (value: { id: string; number: number } | null) => {
    await press(SAY);
    one(page.tree(), "SourceQuestion").props.onConfirm(value);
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
const FIRST = { id: ONE, number: 1 };
const SECOND = { id: TWO, number: 2 };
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
    assert.match(drawn, /Continues Import 1/);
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
      assert.deepEqual(answersOf(last()), [NOTHING]);
      await identify(0);
      await pick(page, columnSelect(page), "left_out");
      assert.equal(last()[0]?.mappings[0]?.identify, 0);
      assert.deepEqual(answersOf(last()), [NOTHING]);
      assert.ok(hasButton(page, SAY));
    });

    it("another column, there and back", async () => {
      const { page, last } = await confirmed();
      const make = columnSelect(page);
      await pick(page, make, "asset.make");
      assert.deepEqual(answersOf(last()), [NOTHING]);
      await pick(page, make, "left_out");
      assert.deepEqual(answersOf(last()), [NOTHING]);
    });

    it("the saved matches, chosen again", async () => {
      const { page, last } = await confirmed();
      await pick(page, "Saved matches", "1");
      assert.deepEqual(answersOf(last()), [NOTHING]);
    });

    it("the import it continues, there and back", async () => {
      const { page, from, last } = await confirmed();
      const change = elements(page.tree()).find(
        (e) => e.props["aria-label"] === "Change where assets.csv is from",
      );
      assert.ok(change);
      change.props.onClick();
      page.tree();
      await tick();
      assert.deepEqual(answersOf(last()), [NOTHING]);
      await from(SECOND);
      assert.deepEqual(answersOf(last()), [
        { continues: TWO, confirmed_id_column: undefined },
      ]);
      elements(page.tree())
        .find(
          (e) => e.props["aria-label"] === "Change where assets.csv is from",
        )
        ?.props.onClick();
      page.tree();
      await tick();
      await from(FIRST);
      assert.deepEqual(answersOf(last()), [
        { continues: ONE, confirmed_id_column: undefined },
      ]);
      assert.ok(hasButton(page, CHECK));
    });
  });

  describe("overrides nothing else", () => {
    for (const [error, words] of [
      [{ error: "no_shared_ids", batch: 1 }, /isn’t from the same system/],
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

    it("can't mix a new system with an import that continues one", async () => {
      const ask = async (value: typeof FIRST | null) => {
        const { page, from, press } = await open(
          (sources) =>
            sources[0]?.continues === undefined
              ? unclear("a.csv")
              : unclear("b.csv"),
          { files },
        );
        await from(value);
        await press(SAY);
        return one(page.tree(), "SourceQuestion").props.other;
      };
      assert.equal(await ask(FIRST), "continues");
      assert.equal(await ask(null), "new");
    });
  });
});

/** What the question's own frame draws: its form, buttons and answers. */
const framed = (page: Mounted) => {
  const { type, props } = one(page.tree(), "Question");
  return mount(type as Drawn["type"], props).tree();
};

describe("Which import does it continue?", () => {
  const drawn = (props = {}) => {
    const said: unknown[] = [];
    const page = mount(SourceQuestion as Drawn["type"], {
      file: FILE,
      batches: [FIRST, SECOND],
      other: null,
      past: [],
      when: () => "",
      onConfirm: (value: unknown) => said.push(value),
      onClose: () => said.push("closed"),
      ...props,
    });
    const submit = () =>
      one(framed(page), "form").props.onSubmit({ preventDefault() {} });
    const off = () =>
      elements(framed(page)).find((e) => e.props.type === "submit")?.props
        .disabled;
    const radios = () =>
      elements(page.tree())
        .filter((e) => nameOf(e) === "Radio")
        .map((e) => [e.props.value, !!e.props.isDisabled]);
    return { page, said, submit, off, radios };
  };

  it("chooses nothing for the Admin, and confirms nothing until they do", () => {
    const { page, said, submit, off } = drawn();
    assert.equal(one(page.tree(), "RadioGroup").props.value, null);
    assert.equal(off(), true);
    submit();
    assert.deepEqual(said, []);
    one(page.tree(), "RadioGroup").props.onChange(TWO);
    assert.equal(off(), false);
    submit();
    one(page.tree(), "RadioGroup").props.onChange("new");
    submit();
    assert.deepEqual(said, [SECOND, null]);
  });

  it("disables what the other file rules out, and says so", () => {
    const a = drawn({ other: "continues" });
    assert.deepEqual(a.radios(), [
      [ONE, false],
      [TWO, false],
      ["new", true],
    ]);
    assert.match(text(a.page.tree()), /Leave one of the files out/);
    assert.deepEqual(drawn({ other: "new" }).radios(), [
      [ONE, true],
      [TWO, true],
      ["new", false],
    ]);
  });
});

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
    sheet("West", { continues: null }),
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
    NOTHING,
    west,
    NOTHING,
  ]);
  assert.deepEqual(sent(changeDraft(drafts, second, {})), [
    east,
    NOTHING,
    NOTHING,
  ]);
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
      batch: 1,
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
