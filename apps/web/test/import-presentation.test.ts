import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import type {
  ImportBatch,
  ImportCounts,
  ImportKind,
  ImportOutcome,
  ImportPreview,
} from "@hum/session";
import {
  dialogLines,
  importHeadline,
  kindsInHum,
  leftOutByFile,
  noneRefused,
  nothingComesIn,
} from "../src/import/import-lines.ts";
import {
  QUESTION_WIDTH,
  questionPlace,
  questionShift,
  type SheetView,
  type Subject,
} from "../src/import/question-place.ts";
import type { ImportApi } from "../src/import-api.ts";
import { type Draft, draftOf, type Matching } from "../src/import-model.ts";
import {
  type Drawn,
  deep,
  elements,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";

const parts = await import("../src/import/ImportParts.tsx");
const { ImportPage } = await import("../src/import/ImportPage.tsx");

const none: ImportCounts = {
  new: 0,
  no_change: 0,
  skipped: 0,
  left_out: 0,
  error: 0,
};
const some = (counts: Partial<ImportCounts>): ImportCounts => ({
  ...none,
  ...counts,
});
const outcomes = (
  kind: ImportKind | undefined,
  result: ImportOutcome["result"],
  count: number,
): ImportOutcome[] =>
  Array.from({ length: count }, (_, i) => ({
    rows: [i + 2],
    ...(kind ? { kind } : {}),
    source_id: null,
    name: `Record ${i}`,
    result,
    reason: null,
    parent: null,
    location: null,
  }));
const previewOf = (
  records: ImportOutcome[],
  counts: Partial<ImportCounts>,
): ImportPreview => ({
  outcomes: records,
  counts: some(counts),
  digest: "d",
});

function draft(
  name: string,
  headers: string[],
  matches: Matching[],
  split?: number,
): Draft {
  const base = draftOf(
    {
      upload: { file_name: name, file: "" },
      source: {
        name,
        sheet: null,
        rows: [
          { row: 1, cells: headers },
          { row: 2, cells: headers.map((_, i) => `value ${i}`) },
        ],
      },
    },
    1,
  );
  assert.ok(base.table);
  return {
    ...base,
    matches,
    ...(split === undefined
      ? {}
      : { split: { column: split, choices: [] } as Draft["split"] }),
  };
}

/** The words an element and all it holds would show. */
function said(tree: unknown): string {
  if (typeof tree === "string" || typeof tree === "number") return `${tree}`;
  if (Array.isArray(tree)) return tree.map(said).join("");
  if (!tree || typeof tree !== "object" || !("props" in tree)) return "";
  return said((tree as Drawn).props.children);
}

describe("the import dialog", () => {
  it("gives each kind a line, then counts what stays out without naming it", () => {
    const lines = dialogLines(
      previewOf(
        [
          ...outcomes("location", "new", 2),
          ...outcomes("asset", "new", 1),
          ...outcomes("asset", "error", 1),
          ...outcomes("location", "no_change", 1),
          ...outcomes("asset", "skipped", 1),
        ],
        { new: 3, error: 1, no_change: 1, skipped: 1 },
      ),
      [
        { file: "a.csv", columns: ["Colour", "Weight"] },
        { file: "b.csv", columns: ["Colour"] },
      ],
    );
    assert.equal(lines.length, 5);
    assert.deepEqual(lines.slice(0, 3), [
      "2 new locations come in.",
      "1 new asset comes in.",
      "3 columns stay out.",
    ]);
    assert.match(lines[3] ?? "", /^1 record/);
    assert.match(lines[4] ?? "", /^2 records/);
    assert.ok(lines.every((line) => !/Colour|Weight/.test(line)));
  });

  it("says one of each as one, for a file of one kind", () => {
    assert.deepEqual(
      dialogLines(
        previewOf(outcomes(undefined, "new", 1), { new: 1 }),
        [{ file: "a.csv", columns: ["Colour"] }],
        "location",
      ),
      ["1 new location comes in.", "1 column stays out."],
    );
  });

  it("leaves out every line with nothing to say", () => {
    assert.deepEqual(
      dialogLines(
        previewOf(outcomes("asset", "new", 7), { new: 7 }),
        [],
        "asset",
      ),
      ["7 new assets come in."],
    );
  });

  it("keeps the names on Whole import, under the file each is in", () => {
    const files = leftOutByFile([
      draft(
        "a.csv",
        ["Name", "Colour", ""],
        [
          {
            kind: "location",
            columns: ["name", "left_out", "left_out"],
            identify: null,
          },
        ],
      ),
      // Two kinds in one file: a column stays out only when neither takes it.
      draft(
        "b.csv",
        ["Kind", "Name", "Under", "Colour"],
        [
          {
            kind: "location",
            columns: ["left_out", "name", "left_out", "left_out"],
            identify: null,
          },
          {
            kind: "asset",
            columns: ["left_out", "name", "location", "left_out"],
            identify: null,
          },
        ],
        0,
      ),
      draft(
        "c.csv",
        ["Name"],
        [{ kind: "asset", columns: ["name"], identify: null }],
      ),
    ]);
    assert.deepEqual(files, [
      { file: "a.csv", columns: ["Colour", "Column 3"] },
      { file: "b.csv", columns: ["Colour"] },
    ]);
    const drawn = elements(parts.LeftOutColumns({ files }));
    assert.deepEqual(drawn.filter((e) => e.type === "dt").map(said), [
      "a.csv",
      "b.csv",
    ]);
    assert.deepEqual(drawn.filter((e) => e.type === "dd").map(said), [
      "Colour, Column 3",
      "Colour",
    ]);
  });
});

describe("opening import files", () => {
  const browser = globalThis as { matchMedia?: unknown; window?: unknown };
  afterEach(() => {
    unmountAll();
    delete browser.matchMedia;
    delete browser.window;
  });

  const site = { id: "s", name: "Plant", time_zone: "UTC", role: "admin" };
  function start(
    read: (name: string) => string | null,
    height = 800,
    width = 800,
  ) {
    browser.window = new EventTarget();
    browser.matchMedia = (query: string) => ({
      matches:
        query === "(height < 540px), (width < 1024px) and (height < 600px)" &&
        (height < 540 || (width < 1024 && height < 600)),
    });
    const api = {
      list: async () => ({ ok: true, value: [] }),
      read: async (_: string, upload: { file_name: string }) => {
        const problem = read(upload.file_name);
        return problem
          ? { ok: false, error: { error: "file", problem } }
          : { ok: true, value: [draft(upload.file_name, ["ID"], []).source] };
      },
    } as unknown as ImportApi;
    const page = mount(ImportPage as Drawn["type"], {
      session: { sites: [site], current_site_id: "s", site_id: "s" },
      organisation: "Hum",
      api,
      online: true,
      layout: "wide",
      narrow: false,
      notify: () => {},
      nav: {},
      onDirty: () => {},
      onImported: () => {},
      onSignedOut: () => {},
      onRefused: () => {},
    });
    return {
      narrow: () => one(page.tree(), "OpenImport").props.narrow,
      choose: async (...names: string[]) => {
        await one(page.tree(), "ImportStart").props.onFiles(
          names.map((name) => new File(["x"], name)),
        );
        await new Promise((done) => setTimeout(done, 20));
      },
      notes: () => {
        const { type, props } = one(page.tree(), "ImportStart");
        assert.equal(typeof type, "function");
        return deep(type as (props: never) => unknown, props)
          .filter((e) => e.props.role === "alert")
          .map((note) =>
            elements(note)
              .filter((e) => e.type === "p")
              .map(said),
          );
      },
    };
  }

  for (const [width, height, narrow] of [
    [768, 432, true],
    [768, 540, true],
    [800, 599, true],
    [768, 600, false],
    [1440, 599, false],
    [1440, 539, true],
  ] as const) {
    it(`fits a file at ${width} by ${height}`, async () => {
      const { choose, narrow: actual } = start(() => null, height, width);
      await choose("kiln.csv");
      assert.equal(actual(), narrow);
    });
  }

  it("each have a note with their name and own reason, though two share a name", async () => {
    const { choose, notes } = start((name) =>
      name === "empty.csv" ? "empty" : "unreadable",
    );
    await choose("empty.csv", "torn.csv", "torn.csv");
    const drawn = notes();
    assert.equal(drawn.length, 3);
    assert.match(drawn[0]?.[0] ?? "", /empty\.csv/);
    assert.match(drawn[1]?.[0] ?? "", /torn\.csv/);
    assert.deepEqual(drawn[1], drawn[2]);
    assert.notEqual(drawn[0]?.[1], drawn[1]?.[1]);
    assert.ok(drawn.every(([title]) => !/empty.*torn/.test(title ?? "")));
  });

  it("go as soon as the Admin chooses again", async () => {
    const { choose, notes } = start(() => "unreadable");
    await choose("one.csv", "two.csv");
    assert.equal(notes().length, 2);
    await choose("three.csv");
    assert.deepEqual(
      notes().map(([title]) => /three\.csv/.test(title ?? "")),
      [true],
    );
  });
});

describe("where a question stands", () => {
  const wide: SheetView = {
    width: 1200,
    height: 640,
    scrolled: 0,
    scrollable: 800,
  };
  const at = (left: number, right: number): Subject => ({
    column: { left, right },
    pinned: false,
    after: 168,
    keep: 168,
  });

  it("is right of its column, clear of it and under the head", () => {
    const place = questionPlace(at(352, 552), wide);
    assert.equal(place.left, 560);
    assert.equal(place.top, 70);
    assert.ok((place.top ?? 0) + place.maxHeight <= wide.height);
  });

  it("fits the identifier question beside the source on a 768px screen", () => {
    const source = { ...at(168, 352), identifier: true, keep: 0 };
    const view = { ...wide, width: 768 - 76 };
    const place = questionPlace(source, view);
    assert.equal(place.left, source.column.right + 8);
    assert.equal(place.top, 70);
    assert.equal(place.width, 324);
    assert.equal(place.left + place.width + 8, view.width);
    assert.equal(questionPlace(source, wide).width, QUESTION_WIDTH);
  });

  it("is left of a column that has no room on its right", () => {
    const { left, top } = questionPlace(at(900, 1100), wide);
    assert.equal(left + QUESTION_WIDTH + 8, 900);
    assert.equal(top, 70);
  });

  it("never covers what must stay in sight on the left", () => {
    const { left, bottom } = questionPlace(
      { ...at(900, 1100), keep: 600 },
      wide,
    );
    assert.equal(bottom, 16);
    assert.equal(left + QUESTION_WIDTH + 16, wide.width);
  });

  it("stands at the lower right with the first rows in sight when neither side fits", () => {
    const small = { ...wide, width: 642 };
    const { left, top, bottom, maxHeight } = questionPlace(at(168, 368), small);
    assert.equal(top, null);
    assert.equal(left + QUESTION_WIDTH + 16, small.width);
    const reach = small.height - (bottom ?? 0) - maxHeight;
    assert.ok(reach >= 64 + 3 * 40, "the head and three rows stay clear");
  });

  it("gives a low sheet fewer clear rows, never a question too small to use", () => {
    assert.ok(
      questionPlace(at(168, 368), { ...wide, width: 642, height: 400 })
        .maxHeight >= 240,
    );
  });

  it("follows its column as the sheet scrolls, and stays inside when it leaves", () => {
    assert.equal(questionPlace(at(252, 452), wide).left, 460);
    const gone = questionPlace(at(-500, -300), wide);
    assert.equal(gone.left, 176);
  });

  it("shows a far-right column with the question beside it", () => {
    const far = at(1700, 1900);
    const shift = questionShift(far, wide);
    assert.ok(shift > 0);
    const place = questionPlace(at(1700 - shift, 1900 - shift), wide);
    assert.equal(place.top, 70, "it stands beside the column");
    assert.ok(1700 - shift >= 168 && 1900 - shift <= wide.width);
    assert.ok(place.left >= 0 && place.left + QUESTION_WIDTH <= wide.width);
    assert.ok(
      place.left >= 1900 - shift || place.left + QUESTION_WIDTH <= 1700 - shift,
    );
  });

  it("shows the last column even where the sheet can't scroll far enough", () => {
    const small = { ...wide, width: 642, scrollable: 1258 };
    const shift = questionShift(at(1700, 1900), small);
    assert.ok(1700 - shift >= 168 && 1900 - shift <= small.width);
  });

  it("moves nothing for a column already in its place or pinned", () => {
    assert.equal(questionShift(at(352, 552), wide), 0);
    assert.equal(questionShift({ ...at(0, 168), pinned: true }, wide), 0);
  });

  it("still stands in the sheet with no column to go by", () => {
    const { left, bottom } = questionPlace(null, wide);
    assert.equal(left + QUESTION_WIDTH + 16, wide.width);
    assert.equal(bottom, 16);
  });
});

describe("a value question on a narrow page", () => {
  afterEach(unmountAll);
  const table = draft("a.csv", ["Kind", "Name"], []).table;
  const drawn = (narrow: boolean) => {
    const question = mount(parts.KindValuesQuestion as Drawn["type"], {
      answer: {},
      table,
      column: 0,
      narrow,
      onConfirm: () => {},
      onClose: () => {},
    }).tree();
    const { type, props } = one(question, "ValueQuestion");
    return elements(mount(type, props).tree());
  };

  it("gives each value a block with its names, and no table", () => {
    const page = drawn(true);
    assert.equal(
      page.some((e) => e.type === "table"),
      false,
    );
    assert.equal(page.filter((e) => e.type === "li").length, 1);
    assert.deepEqual(page.filter((e) => e.type === "dt").map(said), [
      "In the file",
      "Records",
    ]);
    const select = page.find((e) => nameOf(e) === "Select");
    assert.equal(select?.props["aria-label"], "value 0");
    assert.match(said(select), /Leave these records out/);
  });

  it("keeps the table where there is room", () => {
    assert.equal(drawn(false).filter((e) => e.type === "table").length, 1);
  });
});

describe("None of these", () => {
  const batch = (kinds_in_hum?: ImportKind[]) =>
    ({ id: "b", number: 1, kinds_in_hum }) as unknown as ImportBatch;
  const ask = (inHum: ImportKind[], shared = false) =>
    noneRefused({ kind: "asset", site: "Plant", inHum, shared });

  it("can be chosen until records of that kind from an import are in Hum", () => {
    assert.equal(ask([]), null);
    assert.equal(ask(["location"]), null);
    assert.match(ask(["asset"]) ?? "", /Plant/);
    assert.match(ask(["location", "asset"]) ?? "", /Plant/);
  });

  it("can't be chosen when two files bring in the same kind", () => {
    assert.ok(ask([], true));
  });

  it("goes by what the server says of every import, and by nothing until it answers", () => {
    assert.deepEqual(kindsInHum(null), []);
    assert.deepEqual(kindsInHum([batch(), batch([])]), []);
    assert.deepEqual(kindsInHum([batch(["asset"]), batch(["location"])]), [
      "location",
      "asset",
    ]);
  });

  it("gives its place to the reason, and a column can still be chosen", () => {
    const { table } = draft("a.csv", ["ID", "Name"], []);
    const question = (refused: string | null) =>
      elements(
        mount(parts.IdentifyQuestion as Drawn["type"], {
          answer: {},
          kind: "asset",
          table,
          chosen: undefined,
          file: "a.csv",
          noneRefused: refused,
          onConfirm: () => {},
          onClose: () => {},
        }).tree(),
      );
    const values = (page: Drawn[]) =>
      page.filter((e) => nameOf(e) === "Radio").map((e) => e.props.value);
    assert.deepEqual(values(question(null)), ["0", "1", "none"]);
    const page = question("Because.");
    assert.deepEqual(values(page), ["0", "1"]);
    assert.ok(page.some((e) => e.type === "p" && said(e) === "Because."));
    unmountAll();
  });
});

describe("the line that says where the import stands", () => {
  const line = (more: Partial<Parameters<typeof importHeadline>[0]>) =>
    importHeadline({
      left: 0,
      named: true,
      files: 1,
      counts: null,
      answered: true,
      online: true,
      ...more,
    });

  const noneYet = "No records can come in yet.";
  const noneNew = "No new records come in.";
  const nothingHere = "Nothing in this file is new.";
  const zeroWork: [string, Partial<ImportCounts>, string, number?][] = [
    ["all errors", { error: 7 }, noneYet],
    ["one error", { error: 1 }, noneYet],
    ["all errors, several files", { error: 7 }, noneYet, 3],
    ["errors and no change", { error: 1, no_change: 4 }, noneNew],
    ["errors and left out", { error: 1, left_out: 4 }, noneNew],
    [
      "no change, skipped and left out",
      { no_change: 1, skipped: 1, left_out: 1 },
      noneNew,
    ],
    ["all left out", { left_out: 4 }, "Every record is left out."],
    ["the one left out", { left_out: 1 }, "The only record is left out."],
    ["all here", { no_change: 3 }, nothingHere],
    [
      "all here, some with other values",
      { no_change: 3, skipped: 1 },
      nothingHere,
    ],
    [
      "all here, several files",
      { no_change: 3 },
      "Nothing in these files is new.",
      3,
    ],
    ["no records", {}, noneNew],
  ];
  for (const [name, counts, text, files = 1] of zeroWork)
    it(`${name}: ${text}`, () => {
      assert.equal(line({ files, counts: some(counts) }), text);
    });

  it("never says nothing comes in while something would, new or refreshed", () => {
    const nothing = new Set([noneYet, ...zeroWork.map(([, , text]) => text)]);
    for (const [name, counts] of zeroWork)
      for (const more of [{ new: 1 }, { refreshed: 1 }]) {
        const found = { ...some(counts), ...more };
        assert.equal(nothingComesIn(found, 1), null, name);
        assert.ok(!nothing.has(line({ counts: found })), name);
      }
  });

  it("says what comes in when something does", () => {
    assert.match(line({ counts: some({ new: 1, error: 9 }) }), /^1 /);
  });

  it("says Hum is checking only while it can be", () => {
    const checking = line({ answered: false });
    assert.match(checking, /^Checking/);
    assert.equal(line({ answered: false, online: false }), "Nothing is saved.");
    // The preview failed or was refused.
    assert.equal(line({ answered: true }), "Nothing is saved.");
  });
});

describe("counts below 768", () => {
  afterEach(unmountAll);
  const page = (counts: ImportCounts | null) =>
    elements(
      mount(parts.ImportCountsTable as Drawn["type"], {
        narrow: true,
        groups: [{ kind: "location", file: "a.csv", counts }],
        total: counts,
        onOpen: () => {},
      }).tree(),
    );
  const words = (drawn: Drawn[], type: string) =>
    drawn.filter((e) => e.type === type).map(said);

  it("folds what is zero under one line that names it", () => {
    const drawn = page(some({ new: 3 }));
    assert.deepEqual(words(drawn, "dt").slice(0, 2), ["Records", "New"]);
    assert.deepEqual(words(drawn, "summary"), [
      "No records: 4",
      "No records: 4",
    ]);
    assert.deepEqual(words(drawn, "li").slice(0, 4), [
      "No change",
      "Skipped",
      "Left out",
      "Errors",
    ]);
  });

  it("folds nothing Hum doesn't know yet, and draws no fold with no zeros", () => {
    const unknown = page(null);
    assert.deepEqual(words(unknown, "summary"), []);
    assert.equal(words(unknown, "dt").length, 2 * 6);
    const full = { new: 1, no_change: 1, skipped: 1, left_out: 1, error: 1 };
    assert.deepEqual(words(page(full), "summary"), []);
  });
});

it("a tab's focus ring stays inside the row that would cut it", () => {
  // The page's own `:focus-visible` rule is outside every layer, so the
  // shared part's inset utility loses to it. Import says it again in its own bar.
  const css = readFileSync(
    new URL("../src/import.css", import.meta.url),
    "utf8",
  );
  assert.match(
    css,
    /\.import-bar \[role="tab"\]:focus-visible \{\s*outline-offset: calc\(-1 \* var\(--focus-width\)\);/,
  );
});
