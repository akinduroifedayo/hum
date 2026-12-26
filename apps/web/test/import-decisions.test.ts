import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportOutcome,
  type ImportPreview,
  type ImportSet,
  type ImportSource,
  importTable,
  splitRows,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import {
  addKind,
  assignColumn,
  changeHeader,
  changeKind,
  changeSplit,
  choiceOf,
  chooseColumn,
  chooseIdentifier,
  confirmsByKey,
  type Draft,
  draftOf,
  endSplit,
  headMove,
  leaveOutRest,
  placeFaults,
  placementsOf,
  requestOf,
  sourceQuestions,
  startMatching,
  typesAhead,
} from "../src/import-model.ts";
import {
  button,
  type Drawn,
  elements as drawnIn,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";

const { OpenImport } = await import("../src/import/OpenImport.tsx");

// Decisions an Admin made stay until something they rest on changes, and every
// one of them can be undone (DESIGN.md, Import: Footer).

const sourceOf = (name: string, text: string): ImportSource => ({
  name,
  sheet: null,
  rows: text
    .trim()
    .split("\n")
    .map((line, i) => ({ row: i + 1, cells: line.split(",") }))
    .filter(({ cells }) => cells.some(Boolean)),
});

const ROOMS = sourceOf("rooms.csv", "ID,Name,Parent\nL1,Hall,\nL2,Bay,Hall");
const FANS = sourceOf("fans.csv", "ID,Name,Make,Place\nA1,Fan,Vex,\nA2,Pump,,");
const NINE = sourceOf(
  "nine.csv",
  "ID,Name,Make,Model,Serial,Place,Under,Note,Colour\nA1,Fan,V,M,S,Bay,,n,red",
);
const MIXED = sourceOf(
  "mixed.csv",
  "Kind,Name,Note\nLocation,Annex,x\nAsset,Tumbler,y\nMeter,Hours,z\nPM,Oil,w",
);
const TITLED = sourceOf(
  "titled.csv",
  "ID,Name,Make\nCode,Name,Maker\nA1,Fan,Vex\nA2,Pump,Vex",
);

/**
 * A stand-in for the server's rules on placements: it refuses one whose asset
 * or target row isn't such a record, ignores one on an asset with its own
 * location, and calls an asset with no place an error.
 */
function check(sources: ImportSource[], sent: ImportSet): ImportPreview {
  const locations: ImportOutcome[] = [];
  const assets: ImportOutcome[] = [];
  const omitted: ImportOutcome[] = [];
  const placed = new Map<string, unknown>();
  const key = (o: unknown) => {
    const { source, row } = o as { source: string; row: number };
    return `${source}#${row}`;
  };
  for (const file of sent.files)
    for (const s of file.sources) {
      const source = sources.find((x) => x.name === file.file_name);
      assert.ok(source);
      const table = importTable(source.rows, s.header_row);
      assert.ok(!("problem" in table));
      const groups = s.split ? splitRows(table, s.split) : null;
      if (s.split) assert.ok(groups, "every value of the split is decided");
      for (const p of s.placements ?? [])
        placed.set(key({ source: source.name, row: p.row }), p.target);
      for (const { row, cells } of groups?.get("left_out") ?? [])
        omitted.push({
          rows: [row],
          origins: [{ source: source.name, row }],
          name: cells[s.split?.column ?? 0] ?? "",
          source_id: null,
          result: "left_out",
          reason: { code: "left_out" },
          parent: null,
          location: null,
        });
      for (const m of s.mappings)
        for (const { row, cells } of groups?.get(m.kind) ?? table.rows) {
          const at = (f: string) =>
            (cells[(m.columns as (string | null)[]).indexOf(f)] ?? "").trim();
          const own =
            at("name") === "" ? ({ code: "name_missing" } as const) : null;
          (m.kind === "location" ? locations : assets).push({
            kind: m.kind,
            rows: [row],
            origins: [{ source: source.name, row }],
            name: at("name"),
            source_id: null,
            result: own ? "error" : "new",
            reason:
              own ??
              (m.kind === "asset" && !at("location")
                ? { code: "location_missing" }
                : null),
            parent: null,
            location: at("location") || null,
          });
        }
    }
  const origin = (o: ImportOutcome) => key(o.origins?.[0]);
  for (const [row, target] of placed) {
    const asset = assets.find((a) => origin(a) === row);
    assert.ok(asset, `the server refuses a placement on ${row}`);
    if (target !== "left_out" && !(target as { id?: string }).id)
      assert.ok(
        locations.some((l) => origin(l) === key(target)),
        `the server refuses a placement in ${key(target)}`,
      );
    if (asset.reason?.code !== "location_missing") continue;
    if (target === "left_out") {
      asset.result = "left_out";
      asset.reason = { code: "left_out" };
      continue;
    }
    const into = locations.find((l) => origin(l) === key(target));
    if (into && into.result === "error")
      asset.reason = {
        code: "parent_error",
        value: "",
        parent: { by: "row", value: into.rows[0] ?? 0 },
      };
    else if (into || (target as { id: string }).id === HUM.id)
      asset.reason = null;
  }
  for (const a of assets)
    if (a.result !== "left_out") a.result = a.reason ? "error" : "new";
  const outcomes = [...locations, ...assets, ...omitted];
  return {
    ...(assets.some((a) => a.reason?.code === "location_missing")
      ? { locations: [HUM] }
      : {}),
    outcomes,
    counts: countImport(outcomes),
    digest: String(outcomes.length),
  };
}

const HUM = {
  id: "3b241101-e2bb-4255-8caf-4136c566a962",
  name: "Dock",
  code: "LOC-1",
};

/** What is drawn, with the heads the sheet takes as its columns. */
const elements = (tree: unknown): Drawn[] =>
  drawnIn(tree).flatMap((e) =>
    nameOf(e) === "RecordGrid"
      ? [
          e,
          ...e.props.columns.flatMap((c: { head: unknown }) => drawnIn(c.head)),
        ]
      : [e],
  );

function open(
  sources: ImportSource[],
  more: {
    narrow?: boolean;
    online?: boolean;
    inHum?: string[];
    api?: unknown;
    onLost?: () => void;
  } = {},
) {
  const asked: ImportSet[] = [];
  const first = {
    siteId: "site",
    siteName: "Plant",
    open: {
      issues: [],
      items: sources.map((source) => ({
        source,
        upload: { file_name: source.name, file: "" },
      })),
    },
    api: createImportApi(async (_, init) => {
      const sent = JSON.parse(String(init?.body)) as ImportSet;
      asked.push(sent);
      return Response.json(check(sources, sent));
    }),
    online: true,
    compact: false,
    inHum: [],
    narrow: false,
    heading: { current: null },
    ...more,
  };
  const page = mount(OpenImport as Drawn["type"], first);
  const press = (text: string, nth = 0) => {
    const found = elements(page.tree()).filter(
      ({ type, props }) => type === "button" && props.children === text,
    )[nth];
    assert.ok(found, `no ${text} button`);
    found.props.onClick();
  };
  const me = {
    tree: page.tree,
    update: (next: typeof more) => page.update(Object.assign(first, next)),
    asked,
    press,
    settle: async () => {
      // One answer can lead to a second question to the server.
      for (let i = 0; i < 4; i++) {
        page.tree();
        await new Promise((done) => setTimeout(done));
      }
      return page.tree();
    },
    kind: (kind: string) => one(page.tree(), "KindQuestion").props.onKind(kind),
    head: (column: string) => {
      const found = elements(page.tree()).find(
        (e) => e.props["aria-label"] === `What ${column} holds`,
      );
      assert.ok(found, `no head for ${column}`);
      return found.props;
    },
    choose: (column: string, value: string) =>
      me.head(column).onChange({ target: { value } }),
    identify: (column: number | null) => {
      const head = elements(page.tree()).find(
        (e) => e.props.className === "import-head-button",
      );
      assert.ok(head);
      head.props.onClick();
      one(page.tree(), "IdentifyQuestion").props.onConfirm(column);
    },
    tab: (key: string) => one(page.tree(), "Tabs").props.onSelectionChange(key),
    counts: () => one(page.tree(), "ImportCountsTable").props.total,
    /** What the foot says was confirmed. */
    said: () => {
      const found = elements(page.tree()).find(
        (e) => e.props["data-import-done"] !== undefined,
      );
      return found ? found.props.title : null;
    },
    notes: () =>
      elements(page.tree()).flatMap((e) =>
        nameOf(e) === "ImportNote" ? [[e.props.title, e.props.children]] : [],
      ),
  };
  return me;
}

type Page = ReturnType<typeof open>;

function decideNine(page: Page) {
  page.kind("asset");
  page.identify(0);
  for (const [column, field] of [
    ["Name", "asset.name"],
    ["Make", "asset.make"],
    ["Model", "asset.model"],
    ["Serial", "asset.serial_number"],
    ["Place", "asset.location"],
    ["Under", "asset.parent"],
    ["Note", "left_out"],
    ["Colour", "left_out"],
  ] as const)
    page.choose(column, field);
}

/** Two locations, and two assets with none, both placed in Bay. */
async function placeTwo(page: Page, target = "0", checking = () => {}) {
  page.kind("location");
  page.kind("asset");
  page.tab("location");
  page.identify(0);
  page.choose("Name", "location.name");
  page.choose("Parent", "location.parent");
  page.tab("asset");
  page.identify(0);
  page.choose("Name", "asset.name");
  page.choose("Make", "asset.make");
  page.choose("Place", "asset.location");
  await page.settle();
  assert.equal(page.counts().new, 2);
  page.press("Place assets");
  const { preview, onConfirm } = one(page.tree(), "PlaceQuestion").props;
  const { locationOptions } = await import("../src/import-model.ts");
  const place = locationOptions(preview)[Number(target)]?.target;
  onConfirm(
    [2, 3].map((row) => ({
      origin: { source: "fans.csv", row },
      target: place,
    })),
  );
  checking();
  await page.settle();
  assert.equal(page.counts().new, 4);
}

const sentPlacements = (page: Page) =>
  page.asked
    .at(-1)
    ?.files.flatMap((f) => f.sources.flatMap((s) => s.placements ?? []));

describe("asking again what a file is or where its names are (M1)", () => {
  afterEach(unmountAll);

  for (const [control, answer] of [
    ["Not this?", (p: Page) => p.kind("asset")],
    ["Change", (p: Page) => one(p.tree(), "HeaderQuestion").props.onChoose(1)],
  ] as const) {
    it(`${control} and the same answer keeps all nine decisions`, async () => {
      const page = open([NINE]);
      decideNine(page);
      await page.settle();
      const before = page.asked.at(-1);
      page.press(control);
      answer(page);
      await page.settle();
      assert.equal(page.counts()?.new, 1);
      assert.equal(page.head("Make").value, "asset.make");
      assert.deepEqual(page.asked.at(-1), before);
    });

    it(`${control} can be closed, and nothing has changed`, async () => {
      const page = open([NINE]);
      decideNine(page);
      await page.settle();
      page.press(control);
      const question = elements(page.tree()).find((e) =>
        ["KindQuestion", "HeaderQuestion"].includes(nameOf(e)),
      );
      assert.equal(typeof question?.props.onClose, "function");
      question?.props.onClose();
      await page.settle();
      assert.equal(page.counts()?.new, 1);
    });
  }

  it("another kind keeps the name and the identifying column, and asks the rest", () => {
    const page = open([NINE]);
    decideNine(page);
    page.press("Not this?");
    page.kind("location");
    assert.equal(page.head("Name").value, "location.name");
    assert.equal(page.head("ID").value, "location.source_id");
    for (const column of ["Make", "Place", "Under", "Note", "Colour"])
      assert.equal(page.head(column).value, "", column);
  });

  it("another header row keeps an answer only under the same name", () => {
    const page = open([TITLED]);
    page.kind("asset");
    page.identify(1);
    page.choose("Name", "asset.name");
    page.choose("ID", "left_out");
    page.choose("Make", "asset.make");
    page.press("Change");
    one(page.tree(), "HeaderQuestion").props.onChoose(2);
    assert.equal(page.head("Name").value, "asset.name");
    assert.equal(page.head("Code").value, "");
    assert.equal(page.head("Maker").value, "");
  });

  it("closing What each row is leaves the column's own answer", async () => {
    const page = open([MIXED]);
    page.kind("asset");
    page.identify(null);
    page.choose("Name", "asset.name");
    page.choose("Note", "left_out");
    page.choose("Kind", "asset.make");
    await page.settle();
    const before = page.counts();
    assert.ok(before);
    page.choose("Kind", "split");
    one(page.tree(), "KindValuesQuestion").props.onClose();
    await page.settle();
    assert.deepEqual(page.counts(), before);
    assert.equal(page.head("Kind").value, "asset.make");
  });
});

describe("placements (M2)", () => {
  afterEach(unmountAll);

  it("stay when a column of another file changes", async () => {
    const page = open([ROOMS, FANS]);
    await placeTwo(page);
    page.tab("location");
    page.choose("Parent", "left_out");
    await page.settle();
    assert.equal(page.counts().new, 4);
    assert.equal(sentPlacements(page)?.length, 2);
    assert.deepEqual(page.notes(), []);
  });

  it("are set aside by name while their location can't come in, and return with it", async () => {
    const page = open([ROOMS, FANS]);
    await placeTwo(page);
    page.tab("location");
    // Parent holds a name for Bay only, so Hall loses its own.
    page.choose("Name", "left_out");
    page.choose("Parent", "location.name");
    await page.settle();
    assert.deepEqual(sentPlacements(page), []);
    const [note] = page.notes();
    assert.match(String(note?.[0]), /^2 placements/);
    assert.match(String(note?.[1]), /Fan · fans\.csv · row 2/);
    assert.match(String(note?.[1]), /Pump · fans\.csv · row 3/);
    button(page.tree(), "Place assets");
    page.choose("Parent", "location.parent");
    page.choose("Name", "location.name");
    await page.settle();
    assert.equal(page.counts().new, 4);
    assert.deepEqual(page.notes(), []);
  });
});

describe("the old number and Name in one column (S6)", () => {
  afterEach(unmountAll);

  it("comes out the same in both orders", async () => {
    const sent = [];
    for (const first of ["identify", "name"]) {
      const page = open([ROOMS]);
      page.kind("location");
      if (first === "identify") page.identify(1);
      page.choose("Name", "location.name");
      if (first === "name") page.identify(1);
      page.choose("ID", "left_out");
      page.choose("Parent", "left_out");
      await page.settle();
      sent.push(page.asked.at(-1));
    }
    assert.ok(sent[0], "nothing is left to decide");
    assert.deepEqual(sent[0], sent[1]);
  });
});

describe("the foot after a confirm (M5)", () => {
  afterEach(unmountAll);

  it("says what was confirmed, and Undo puts back exactly what was there", async () => {
    const page = open([NINE]);
    decideNine(page);
    await page.settle();
    const before = page.asked.at(-1);
    const steps: [string, RegExp, () => void][] = [
      ["a field", /Make/, () => page.choose("Make", "left_out")],
      ["the identifier", /Serial/, () => page.identify(4)],
      [
        "the kind",
        /nine\.csv/,
        () => {
          page.press("Not this?");
          page.kind("location");
        },
      ],
      [
        "the kinds",
        /nine\.csv/,
        () => {
          page.choose("Colour", "split");
          one(page.tree(), "KindValuesQuestion").props.onConfirm({
            column: 8,
            choices: [{ value: "red", kind: "location" }],
          });
        },
      ],
    ];
    for (const [step, words, act] of steps) {
      act();
      assert.match(String(page.said()), words, step);
      page.press("Undo");
      assert.equal(page.said(), null, step);
      await page.settle();
      assert.deepEqual(page.asked.at(-1), before, step);
      assert.equal(page.counts()?.new, 1, step);
    }
  });

  it("undoes leaving out the rest, a header row, and a sheet left out", () => {
    const page = open([TITLED, ROOMS]);
    page.kind("asset");
    page.press("Leave this sheet out");
    page.press("Undo");
    assert.equal(one(page.tree(), "KindQuestion").props.file, "rooms.csv");
    page.kind("location");
    page.tab("asset");
    page.choose("Name", "asset.name");
    page.press("Change");
    const file = one(page.tree(), "HeaderQuestion").props.source.name;
    one(page.tree(), "HeaderQuestion").props.onChoose(2);
    assert.match(String(page.said()), new RegExp(`row 2.*${file}`));
    page.press("Undo");
    assert.equal(page.head("Name").value, "asset.name");
    assert.equal(page.head("ID").value, "");
  });

  it("undoes placements and clearing them", async () => {
    const page = open([ROOMS, FANS]);
    await placeTwo(page);
    page.press("Clear placements");
    await page.settle();
    assert.equal(page.counts().new, 2);
    page.press("Undo");
    await page.settle();
    assert.equal(page.counts().new, 4);
  });

  it("stays through tabs and an opened question, until the next confirm", () => {
    const page = open([NINE]);
    decideNine(page);
    page.choose("Make", "left_out");
    const said = page.said();
    assert.ok(said);
    page.tab("whole");
    assert.equal(page.said(), said);
    page.press("Not this?");
    one(page.tree(), "KindQuestion").props.onClose();
    assert.equal(page.said(), said);
    page.tab("asset");
    page.choose("Model", "left_out");
    assert.match(String(page.said()), /Model/);
  });
});

describe("where a confirm leaves the person (M7, M8)", () => {
  afterEach(unmountAll);
  const selected = (page: Page) => one(page.tree(), "Tabs").props.selectedKey;

  it("placing assets from their own tab stays there", async () => {
    const page = open([ROOMS, FANS]);
    await placeTwo(page);
    assert.equal(selected(page), "asset");
  });

  it("confirming what each row is stays on the kind that was open", () => {
    const page = open([MIXED]);
    page.kind("asset");
    page.choose("Kind", "split");
    one(page.tree(), "KindValuesQuestion").props.onConfirm({
      column: 0,
      choices: [
        { value: "Location", kind: "location" },
        { value: "Asset", kind: "asset" },
        { value: "Meter", kind: "left_out" },
        { value: "PM", kind: "left_out" },
      ],
    });
    assert.equal(selected(page), "asset");
  });

  it("the sheet keeps its place too, whichever of the two lines above it comes or goes", async () => {
    const page = open([ROOMS, FANS]);
    const rows = () => {
      const above = elements(page.tree()).find(
        (e) => e.props.className === "import-notes",
      );
      assert.ok(above);
      const drawn = elements(above);
      return [
        drawn.filter((e) => e.props["data-place"] !== undefined).length,
        drawn.filter((e) => e.props.children === "Clear placements").length,
        drawn.filter((e) => e.props["data-hold"] !== undefined).length,
      ];
    };
    // `Place assets` gives way to `Clear placements`, one line for one line.
    await placeTwo(page, "0", () => assert.deepEqual(rows(), [0, 1, 0]));
    page.tab("asset");
    assert.deepEqual(rows(), [0, 1, 0]);
    page.press("Clear placements");
    assert.deepEqual(rows(), [0, 0, 1]);
    await page.settle();
    assert.deepEqual(rows(), [1, 0, 0]);
    page.choose("Make", "left_out");
    assert.deepEqual(rows(), [0, 0, 1]);
  });

  it("the kinds Hum can't import keep their rows, with no counts, while Hum checks", async () => {
    const page = open([MIXED]);
    page.kind("asset");
    page.choose("Kind", "split");
    one(page.tree(), "KindValuesQuestion").props.onConfirm({
      column: 0,
      choices: [
        { value: "Location", kind: "location" },
        { value: "Asset", kind: "asset" },
        { value: "Meter", kind: "left_out" },
        { value: "PM", kind: "left_out" },
      ],
    });
    const { ImportCountsTable } = await import("../src/import/ImportParts.tsx");
    const table = one(page.tree(), "ImportCountsTable");
    assert.equal(table.props.total, null);
    const drawn = elements(
      mount(ImportCountsTable as Drawn["type"], table.props).tree(),
    );
    const heads = drawn.filter(
      (e) => e.type === "th" && e.props.scope === "row",
    );
    assert.deepEqual(
      heads.map((e) => e.props.children),
      ["Locations", "Assets", "Meter", "PM", "Total"],
    );
    assert.equal(
      drawn.filter((e) => e.props.title === "Not checked yet").length,
      5 * 6,
    );
  });

  it("what is under the counts keeps its place while Hum checks, and can't be read or pressed", async () => {
    const page = open([ROOMS, FANS]);
    await placeTwo(page);
    page.press("Clear placements");
    await page.settle();
    page.tab("whole");
    const parts = () => {
      const drawn = elements(page.tree());
      const place = drawn.find((e) => e.props["data-place"] !== undefined);
      return {
        sum: drawn.find((e) => e.props["data-sum"] !== undefined)?.props.style,
        place: place && [place.props.disabled, place.props.style],
        errors: drawn.find((e) => e.props["data-errors"] !== undefined)?.props
          .style.visibility,
      };
    };
    const hidden = { visibility: "hidden" };
    assert.deepEqual(parts(), {
      sum: undefined,
      place: [false, undefined],
      errors: undefined,
    });
    page.press("Undo");
    assert.equal(one(page.tree(), "ImportCountsTable").props.total, null);
    assert.deepEqual(parts(), {
      sum: hidden,
      place: [true, hidden],
      errors: "hidden",
    });
    await page.settle();
    assert.deepEqual(parts(), {
      sum: undefined,
      place: undefined,
      errors: undefined,
    });
  });
});

const draftFor = (name: string, text: string, header = 1): Draft =>
  draftOf(
    { source: sourceOf(name, text), upload: { file_name: name, file: "" } },
    header,
  );
/** One kind, its columns answered in order, and the column that identifies it. */
function answered(
  draft: Draft,
  kind: "location" | "asset",
  columns: readonly string[],
  identify: number | null = 0,
): Draft {
  assert.ok(draft.table);
  const matching = {
    ...startMatching(draft.table, kind),
    columns: columns as Draft["matches"][number]["columns"],
    identify,
  };
  return { ...draft, columnTab: kind, matches: [matching] };
}

describe("what holds after another header row", () => {
  const TWO = (header: string) => `ID,Name,Name,Make\n${header}\nA1,Fan,x,Vex`;
  const start = (header: string) =>
    answered(draftFor("a.csv", TWO(header)), "asset", [
      "left_out",
      "name",
      "serial_number",
      "make",
    ]);

  it("goes by position and name, so shifted, renamed and repeated names are asked again", () => {
    const same = changeHeader(start("ID,Name,Name,Make"), 2);
    assert.deepEqual(same.matches[0]?.columns, start("").matches[0]?.columns);
    assert.equal(same.matches[0]?.identify, 0);
    const shifted = changeHeader(start("Tag,ID,Name,Name"), 2);
    assert.deepEqual(shifted.matches[0]?.columns, [
      "",
      "",
      "serial_number",
      "",
    ]);
    assert.equal(shifted.matches[0]?.identify, undefined);
    const blank = changeHeader(start(" ,Name,Title,Make"), 2);
    assert.deepEqual(blank.matches[0]?.columns, ["", "name", "", "make"]);
  });

  it("the same row, or one that can't be read, changes nothing", () => {
    const draft = start("x,y,z,w");
    assert.equal(changeHeader(draft, 1), draft);
    assert.equal(changeHeader(draft, 9), draft);
  });

  const KINDS = "Kind,Name\nKind,Name\nLocation,Annex\nKind,Name\nAsset,Fan";
  const split = {
    column: 0,
    choices: [
      { value: "Kind", kind: "left_out" },
      { value: "Location", kind: "location" },
      { value: "Asset", kind: "asset" },
    ],
  } as const;

  it("a value that is gone goes from the split, with a kind that has no rows left", () => {
    const draft = changeSplit(
      answered(draftFor("k.csv", KINDS), "asset", ["left_out", "name"], 1),
      split,
    );
    assert.deepEqual(
      draft.matches.map((m) => m.kind),
      ["location", "asset"],
    );
    const moved = changeHeader(draft, 4);
    assert.deepEqual(moved.split?.choices, [{ value: "Asset", kind: "asset" }]);
    assert.deepEqual(moved.matches, [draft.matches[1]]);
    assert.ok(requestOf([moved]), "nothing is left to decide");
  });

  it("a value that appears has no kind yet, and the rest keep theirs", () => {
    const later = changeSplit(
      answered(draftFor("k.csv", KINDS, 4), "asset", ["left_out", "name"], 1),
      { column: 0, choices: [{ value: "Asset", kind: "asset" }] },
    );
    const earlier = changeHeader(later, 1);
    assert.deepEqual(earlier.split?.choices, [
      { value: "Asset", kind: "asset" },
    ]);
    assert.deepEqual(sourceQuestions(earlier), [{ kind: "asset", target: 0 }]);
    assert.equal(requestOf([earlier]), null);
    const whole = changeSplit(earlier, split);
    assert.deepEqual(
      whole.matches.find((m) => m.kind === "asset"),
      later.matches[0],
    );
  });

  it("without the column that said what each row is, the file is its first kind", () => {
    const draft = changeSplit(
      answered(
        draftFor("k.csv", "Kind,Name\nType,Name\nAsset,Fan"),
        "asset",
        ["left_out", "name"],
        1,
      ),
      {
        column: 0,
        choices: [
          { value: "Type", kind: "location" },
          { value: "Asset", kind: "asset" },
        ],
      },
    );
    const moved = changeHeader(draft, 2);
    assert.equal(moved.split, undefined);
    assert.deepEqual(
      moved.matches.map((m) => [m.kind, m.columns]),
      [["asset", ["", "name"]]],
    );
  });
});

describe("what holds after another kind", () => {
  it("one of two kinds keeps its own answers, and is asked about the other's", () => {
    let draft = answered(
      draftFor("a.csv", "Place,Machine,Note\nBay,Fan,x"),
      "location",
      ["name", "", ""],
      0,
    );
    draft = { ...draft, matches: addKind(draft, "asset") };
    draft = {
      ...draft,
      matches: assignColumn(draft.matches, 1, "asset", "name"),
    };
    draft = {
      ...draft,
      matches: assignColumn(draft.matches, 2, "asset", "left_out"),
    };
    assert.equal(changeKind(draft, "location"), draft, "still its first kind");
    const only = changeKind(draft, "asset");
    assert.deepEqual(only.matches[0]?.columns, ["", "name", "left_out"]);
    assert.equal(only.matches.length, 1);
  });

  it("a file whose every row was left out can be either kind", () => {
    const all = changeSplit(
      answered(draftFor("a.csv", "Kind,Name\nPM,Oil"), "asset", ["", ""], null),
      { column: 0, choices: [{ value: "PM", kind: "left_out" }] },
    );
    assert.deepEqual(all.matches, []);
    const asset = changeKind(all, "asset");
    assert.equal(asset.split, undefined);
    assert.equal(asset.matches.length, 1);
  });

  it("a field in the column that said what each row is keeps the other answers", () => {
    const draft = changeSplit(
      answered(
        draftFor("a.csv", "Kind,Name,Make\nAsset,Fan,Vex"),
        "asset",
        ["", "name", "make"],
        1,
      ),
      { column: 0, choices: [{ value: "Asset", kind: "asset" }] },
    );
    assert.deepEqual(draft.matches[0]?.columns, ["left_out", "name", "make"]);
    const ended = endSplit(draft, "asset", "model");
    assert.equal(ended.split, undefined);
    assert.deepEqual(ended.matches[0]?.columns, ["model", "name", "make"]);
  });
});

describe("the identifying column", () => {
  const { table } = draftFor("a.csv", "ID,Name\n1,Fan");
  assert.ok(table);
  const start = startMatching(table, "asset");

  it("Left out on it drops the number too, whatever else the column held", () => {
    for (const held of [
      chooseColumn(start, 1, "source_id"),
      chooseIdentifier(chooseColumn(start, 1, "name"), 1),
    ]) {
      const out = chooseColumn(held, 1, "left_out");
      assert.equal(out.identify, undefined);
      assert.equal(choiceOf(out, 1), "left_out");
    }
  });

  it("stays one kind's number when another kind takes the column", () => {
    const both = [
      chooseIdentifier(startMatching(table, "location"), 1),
      startMatching(table, "asset"),
    ];
    const [location, asset] = assignColumn(both, 1, "asset", "name");
    assert.equal(location?.identify, 1);
    assert.equal(asset?.columns[1], "name");
  });
});

describe("which placements hold", () => {
  const rooms = () =>
    answered(draftFor("rooms.csv", "ID,Name\nL1,Hall\nL2,Bay"), "location", [
      "left_out",
      "name",
    ]);
  const fans = (text = "ID,Name,Place,Under\nA1,Fan,,\nA2,Pump,,") =>
    answered(draftFor("fans.csv", text), "asset", [
      "left_out",
      "name",
      "left_out",
      "left_out",
    ]);
  const target = { source: "rooms.csv", row: 3 };
  const place = (draft: Draft, ...targets: unknown[]): Draft => ({
    ...draft,
    placements: targets.map((t, i) => ({ row: i + 2, target: t }) as never),
  });
  const asideOf = (
    drafts: Draft[],
    ...rest: [ReturnType<typeof placeFaults>?]
  ) => placementsOf(drafts, ...rest).aside.map((a) => [a.origin.row, a.name]);

  it("a row, a Hum location and left out are all sent", () => {
    const placed = place(fans(), target, { id: HUM.id });
    const sent = requestOf([rooms(), placed]);
    assert.deepEqual(sent?.files[1]?.sources[0]?.placements, placed.placements);
    const out = place(fans(), "left_out", "left_out");
    assert.equal(placementsOf([out]).standing.get(out)?.length, 2);
  });

  it("a target's file is told apart from another with the same row", () => {
    const other = answered(
      draftFor("yard.csv", "ID,Name\nY1,Yard\nY2,Gate"),
      "location",
      ["left_out", "name"],
    );
    const placed = place(fans(), target, { source: "yard.csv", row: 3 });
    assert.deepEqual(asideOf([rooms(), other, placed]), []);
    assert.deepEqual(
      asideOf([rooms(), placed]),
      [[3, "Pump"]],
      "yard is left out",
    );
    const kind = changeKind(rooms(), "asset");
    assert.deepEqual(asideOf([kind, other, placed]), [[2, "Fan"]]);
  });

  it("a header row moved past the target or the asset sets it aside, and back brings it back", () => {
    const placed = place(fans(), target);
    const moved = changeHeader(rooms(), 2);
    assert.deepEqual(asideOf([moved, placed]), []);
    const past = {
      ...rooms(),
      table: { ...rooms().table, rows: [] },
    } as unknown as Draft;
    assert.deepEqual(asideOf([past, placed]), [[2, "Fan"]]);
    const gone = changeHeader(placed, 2);
    assert.deepEqual(asideOf([rooms(), gone]), [[2, ""]]);
    assert.deepEqual(asideOf([rooms(), changeHeader(gone, 1)]), []);
  });

  it("an open decision sets nothing aside", () => {
    const placed = place(fans(), target);
    const { table } = rooms();
    assert.ok(table);
    const open = { ...rooms(), split: { column: 0, choices: [] } };
    assert.deepEqual(asideOf([open, placed]), []);
    const undecided = {
      ...rooms(),
      matches: [startMatching(table, "location")],
    };
    assert.deepEqual(asideOf([undecided, placed]), []);
  });

  it("a split that makes the target something else sets it aside", () => {
    const placed = place(fans(), target);
    const split = changeSplit(rooms(), {
      column: 0,
      choices: [
        { value: "L1", kind: "location" },
        { value: "L2", kind: "left_out" },
      ],
    });
    assert.deepEqual(asideOf([split, placed]), [[2, "Fan"]]);
  });

  it("an asset with a location or parent of its own doesn't use one", () => {
    const text = "ID,Name,Place,Under\nA1,Fan,Hall,\nA2,Pump,,Fan";
    const draft = place(fans(text), target, target);
    assert.deepEqual(asideOf([rooms(), draft]), []);
    const own = answered(draft, "asset", [
      "left_out",
      "name",
      "location",
      "parent",
    ]);
    assert.deepEqual(asideOf([rooms(), own]), [
      [2, "Fan"],
      [3, "Pump"],
    ]);
  });

  it("two rows that become one asset send one place, and tell of a second", () => {
    const text = "ID,Name,Place,Under\nA1,Fan,,\nA2,Fan,,";
    const byName = (t: Draft) =>
      answered(t, "asset", ["left_out", "name", "left_out", "left_out"], 1);
    const alike = byName(place(fans(text), target, target));
    assert.equal(placementsOf([rooms(), alike]).standing.get(alike)?.length, 1);
    assert.deepEqual(asideOf([rooms(), alike]), []);
    const apart = byName(
      place(fans(text), target, { source: "rooms.csv", row: 2 }),
    );
    assert.equal(placementsOf([rooms(), apart]).standing.get(apart)?.length, 1);
    assert.deepEqual(asideOf([rooms(), apart]), [[3, "Fan"]]);
  });

  it("a row of two kinds with nothing for one of them has no such record", () => {
    let both = answered(
      draftFor("both.csv", "Room,Machine\nBay,Fan\n,Pump"),
      "location",
      ["name", ""],
      0,
    );
    both = { ...both, matches: addKind(both, "asset") };
    both = { ...both, matches: assignColumn(both.matches, 1, "asset", "name") };
    both = {
      ...both,
      matches: both.matches.map((m) =>
        m.kind === "asset" ? chooseIdentifier(m, 1) : leaveOutRest(m),
      ),
    };
    const at = (row: number) =>
      place({ ...both, source: both.source }, { source: "both.csv", row });
    assert.deepEqual(asideOf([at(2)]), []);
    assert.deepEqual(asideOf([at(3)]), [[2, "Fan"]]);
  });

  it("follows the last check: a location with an error, or one Hum no longer has", () => {
    const placed = place(fans(), target, { id: HUM.id });
    const faults = placeFaults({
      outcomes: [
        {
          kind: "location",
          origins: [target],
          rows: [3],
          source_id: null,
          name: "",
          result: "error",
          reason: { code: "name_missing" },
          parent: null,
          location: null,
        },
      ],
      locations: [],
      counts: countImport([]),
      digest: "",
    });
    assert.deepEqual(asideOf([rooms(), placed], faults), [
      [2, "Fan"],
      [3, "Pump"],
    ]);
  });
});

describe("answers that come late or never", () => {
  afterEach(unmountAll);

  /** Every request waits until the test answers it. */
  function slow(sources: ImportSource[]) {
    const waiting: {
      sent: ImportSet & { id?: string; digest?: string };
      answer: (r: Response) => void;
    }[] = [];
    const page = open(sources, {
      api: createImportApi(
        (_, init) =>
          new Promise((answer) =>
            waiting.push({ sent: JSON.parse(String(init?.body)), answer }),
          ),
      ),
    } as never);
    return { page, waiting };
  }
  const start = (page: Page) => {
    page.kind("asset");
    page.identify(0);
    page.choose("Name", "asset.name");
    page.choose("Place", "left_out");
    page.choose("Make", "asset.make");
    page.tree();
  };
  const yes = (counts: number, digest: string) => {
    const outcomes = Array.from(
      { length: counts },
      (_, i): ImportOutcome => ({
        kind: "asset",
        origins: [{ source: "fans.csv", row: i + 2 }],
        rows: [i + 2],
        source_id: null,
        name: "Fan",
        result: "new",
        reason: null,
        parent: null,
        location: null,
      }),
    );
    return Response.json({ outcomes, counts: countImport(outcomes), digest });
  };

  it("an older preview never shows, whichever order they come in", async () => {
    const { page, waiting } = slow([FANS]);
    start(page);
    page.choose("Make", "left_out");
    page.tree();
    assert.equal(waiting.length, 2);
    waiting[1]?.answer(yes(2, "new"));
    await page.settle();
    assert.equal(page.counts().new, 2);
    waiting[0]?.answer(yes(1, "old"));
    await page.settle();
    assert.equal(page.counts().new, 2);
    page.press("Undo");
    await page.settle();
    assert.equal(page.counts(), null, "asked again, not shown from before");
    waiting[2]?.answer(yes(1, "again"));
    await page.settle();
    assert.equal(page.counts().new, 1);
  });

  const send = (page: Page) => {
    elements(page.tree())
      .find(
        (e) =>
          e.type === "button" && /^Import \d/.test(String(e.props.children)),
      )
      ?.props.onClick();
    return one(page.tree(), "Modal").props.onSubmit({ preventDefault() {} });
  };

  it("an import nobody heard back from keeps its id and digest through a cancel, the same answer and Undo", async () => {
    const { page, waiting } = slow([FANS]);
    start(page);
    waiting[0]?.answer(yes(2, "first"));
    await page.settle();
    send(page);
    waiting[1]?.answer(Response.json({}, { status: 500 }));
    await page.settle();
    one(page.tree(), "Modal").props.onClose();
    page.press("Not this?");
    one(page.tree(), "KindQuestion").props.onClose();
    page.press("Change");
    one(page.tree(), "HeaderQuestion").props.onChoose(1);
    page.choose("Make", "left_out");
    page.tree();
    page.press("Undo");
    await page.settle();
    assert.equal(page.counts()?.new, 2);
    const from = waiting.length;
    send(page);
    const [first, second] = [waiting[1]?.sent, waiting[from]?.sent];
    assert.ok(first?.id);
    assert.deepEqual(second, first);
  });

  it("a site that changed keeps every answer and the placements that still hold", async () => {
    let changed = false;
    const sent: ImportSet[] = [];
    const page = open([ROOMS, FANS], {
      api: createImportApi(async (url, init) => {
        const { id, digest, ...set } = JSON.parse(String(init?.body));
        sent.push(set);
        const preview = check([ROOMS, FANS], set);
        if (String(url).endsWith("/preview")) return Response.json(preview);
        changed = true;
        return Response.json(
          { error: "preview_changed", preview: { ...preview, digest: "now" } },
          { status: 409 },
        );
      }),
    } as never);
    await placeTwo(page);
    const before = sent.at(-1);
    await send(page);
    assert.ok(changed);
    await page.settle();
    assert.equal(page.counts().new, 4);
    // Drawn on both tabs.
    assert.deepEqual(
      [...new Set(page.notes().map(([title]) => title))],
      ["Plant changed since the preview"],
    );
    await send(page);
    assert.deepEqual(sent.at(-1), before);
  });

  it("no Import while a question is open over answers that are all made", async () => {
    const page = open([NINE]);
    decideNine(page);
    await page.settle();
    const blocked = () =>
      elements(page.tree()).find(
        (e) => e.type === "button" && e.props.children === "Import 1 asset",
      )?.props.disabled;
    assert.equal(blocked(), false);
    page.choose("Colour", "split");
    assert.equal(blocked(), true);
    one(page.tree(), "KindValuesQuestion").props.onClose();
    page.press("Not this?");
    assert.equal(blocked(), undefined, "it isn't there at all");
  });
});

describe("a question with no connection", () => {
  afterEach(unmountAll);

  const table = importTable(NINE.rows, 1);
  const mixed = importTable(MIXED.rows, 1);
  assert.ok(!("problem" in table) && !("problem" in mixed));
  const places = check([FANS], {
    files: [
      {
        file_name: FANS.name,
        file: "",
        sources: [
          {
            name: FANS.name,
            header_row: 1,
            mappings: [
              {
                kind: "asset",
                identify: 0,
                columns: ["source_id", "name", "left_out", "left_out"],
              },
            ],
          },
        ],
      },
    ],
  } as unknown as ImportSet);
  const fields = (drawn: Drawn[]) =>
    drawn.filter((e) => ["RadioGroup", "Select"].includes(nameOf(e) ?? ""));
  /** What is asked, the answer picked, and the answer it can open with. */
  const asks = {
    HeaderQuestion: ["onChoose", { source: NINE }, "1", { chosen: 1 }],
    KindQuestion: [
      "onKind",
      { file: NINE.name, table },
      "asset",
      { chosen: "asset" },
    ],
    IdentifyQuestion: [
      "onConfirm",
      { kind: "asset", table },
      "0",
      { chosen: 0 },
    ],
    KindValuesQuestion: [
      "onConfirm",
      { table: mixed, column: 0 },
      "left_out",
      {
        previous: {
          column: 0,
          choices: ["Location", "Asset", "Meter", "PM"].map((value) => ({
            value,
            kind: "left_out",
          })),
        },
      },
    ],
    PlaceQuestion: ["onConfirm", { preview: places }, "0", null],
  } as const;

  /** One question on its own, drawn down to its form. */
  async function ask(name: keyof typeof asks, more: object = {}) {
    const parts = await import("../src/import/ImportParts.tsx");
    const [answer, props, pick] = asks[name];
    const done = { submits: 0, answers: [] as unknown[], closes: 0 };
    const focused: string[] = [];
    const node = (e: Drawn) => ({
      focus: () => focused.push(String(e.type)),
      closest: () => null,
      scrollTo() {},
    });
    const answerDraft = {};
    const all = (online: boolean) => ({
      answer: answerDraft,
      ...props,
      ...more,
      online,
      [answer]: (value: unknown) => done.answers.push(value),
      onClose: () => done.closes++,
    });
    const outer = mount(parts[name] as Drawn["type"], all(true), node);
    const inside = () =>
      elements(outer.tree()).find((e) => nameOf(e) === "ValueQuestion");
    const values = inside();
    const inner =
      values && mount(values.type as Drawn["type"], values.props, node);
    const drawn = () => {
      const next = inside();
      if (next) inner?.update(next.props);
      const now = elements((inner ?? outer).tree());
      // The title of a question about a file is a part of its own.
      const head = now.find((e) => nameOf(e) === "FileQuestionHead");
      if (head) head.props.heading.current = node({ type: "h2", props: {} });
      return now;
    };
    const form = () => {
      const found = drawn().find((e) => e.type === "form");
      assert.ok(found);
      return found;
    };
    drawn();
    focused.length = 0;
    return {
      done,
      focused,
      connect: (online: boolean) => {
        outer.update(all(online));
        drawn();
      },
      pick: () => {
        fields(drawn()).forEach((_, i) => {
          const field = fields(drawn())[i];
          assert.ok(field);
          field.props.onChange(
            nameOf(field) === "Select" ? { target: { value: pick } } : pick,
          );
        });
      },
      disabled: () =>
        drawn().find((e) => e.props.type === "submit")?.props.disabled,
      /** Enter submits the form itself, from the button or a radio. */
      enter: () => form().props.onSubmit({ preventDefault() {} }),
      press: (key: string) => {
        const { onKeyDown, onSubmit } = form().props;
        onKeyDown({
          key,
          metaKey: false,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
          repeat: false,
          target: { closest: () => null },
          currentTarget: {
            requestSubmit: () => {
              done.submits++;
              onSubmit({ preventDefault() {} });
            },
          },
          preventDefault() {},
        });
      },
    };
  }

  for (const name of Object.keys(asks) as (keyof typeof asks)[]) {
    const before = asks[name][3];
    it(`${name} can't be confirmed by button, Enter or C, and still closes`, async () => {
      for (const more of before ? [{}, before] : [{}]) {
        const q = await ask(name, more);
        q.connect(false);
        q.pick();
        assert.equal(q.disabled(), true);
        q.enter();
        q.press("c");
        assert.deepEqual([q.done.submits, q.done.answers], [0, []]);
        q.press("Escape");
        assert.equal(q.done.closes, 1);
      }
    });

    it(`${name} keeps what is picked through a drop, and then confirms it`, async () => {
      for (const [when, how] of [
        ["before the drop", "enter"],
        ["while offline", "c"],
      ] as const) {
        const q = await ask(name);
        if (when === "before the drop") q.pick();
        q.connect(false);
        if (when === "while offline") q.pick();
        q.connect(true);
        assert.equal(q.disabled(), false, when);
        assert.equal(q.done.answers.length, 0);
        if (how === "enter") q.enter();
        else q.press("c");
        assert.equal(q.done.answers.length, 1, when);
      }
    });

    it(`${name} takes focus to its title when Confirm loses it, and never on the way back`, async () => {
      const q = await ask(name);
      const at = (disabled: boolean) =>
        Object.assign(document, { activeElement: { matches: () => disabled } });
      at(false);
      q.connect(false);
      assert.deepEqual(q.focused, [], "focus elsewhere stays");
      q.connect(true);
      at(true);
      q.connect(false);
      assert.deepEqual(q.focused, ["h2"]);
      at(false);
      q.connect(true);
      assert.deepEqual(q.focused, ["h2"]);
    });
  }

  for (const name of [
    "IdentifyQuestion",
    "KindValuesQuestion",
    "PlaceQuestion",
  ] as const) {
    it(`${name} restores unconfirmed answers when the layout remounts it`, async () => {
      const answer = {};
      const sheet = await ask(name, { answer, narrow: false });
      sheet.pick();
      assert.equal(sheet.done.answers.length, 0);
      const column = await ask(name, { answer, narrow: true });
      assert.equal(column.disabled(), false);
      column.enter();
      assert.equal(column.done.answers.length, 1);
      const back = await ask(name, { answer, narrow: false });
      back.enter();
      assert.deepEqual(back.done.answers, column.done.answers);
    });
  }

  it("keeps a draft across resizing but drops it on close or another question", () => {
    const page = open([MIXED]);
    page.kind("asset");
    const identify = () => {
      const head = elements(page.tree()).find(
        (e) => e.props.className === "import-head-button",
      );
      assert.ok(head);
      head.props.onClick();
      return one(page.tree(), "IdentifyQuestion").props;
    };
    const first = identify().answer;
    first.identifier = "1";
    page.update({ narrow: true });
    const current = one(page.tree(), "IdentifyQuestion").props;
    assert.equal(current.answer, first);
    current.onClose();
    page.tree();
    page.update({ narrow: false });
    const reopened = identify().answer;
    assert.equal(reopened.identifier, undefined);
    page.choose("Kind", "split");
    assert.notEqual(
      one(page.tree(), "KindValuesQuestion").props.answer,
      reopened,
    );
  });

  it("does not carry a pending identifier to another file", () => {
    const page = open([ROOMS, FANS]);
    page.kind("location");
    page.kind("asset");
    const askFile = (kind: string) => {
      page.tab(kind);
      const head = elements(page.tree()).find(
        (e) => e.props.className === "import-head-button",
      );
      assert.ok(head);
      head.props.onClick();
      return one(page.tree(), "IdentifyQuestion").props;
    };
    const rooms = askFile("location");
    rooms.answer.identifier = "1";
    const fans = askFile("asset");
    assert.notEqual(rooms.file, fans.file);
    assert.equal(fans.answer.identifier, undefined);
  });

  it("the page tells every question, and the offline note is over each, narrow too", () => {
    for (const narrow of [false, true]) {
      const page = open([MIXED], { narrow, online: false });
      const told = (name: string) => {
        const question = one(page.tree(), name).props;
        assert.equal(question.online, false, name);
        assert.ok(
          elements(page.tree()).some((e) => nameOf(e) === "OfflineNote"),
          `no note over ${name}${narrow ? ", narrow" : ""}`,
        );
        return question;
      };
      told("KindQuestion").onKind("asset");
      const head = elements(page.tree()).find(
        (e) => e.props.className === "import-head-button",
      );
      head?.props.onClick();
      told("IdentifyQuestion").onClose();
      page.choose("Kind", "split");
      told("KindValuesQuestion").onClose();
      page.press("Change");
      told("HeaderQuestion");
    }
  });

  it("places being picked outlive a connection that comes back badly", async () => {
    for (const narrow of [false, true]) {
      let answer: "well" | "badly" = "well";
      const page = open([FANS], {
        narrow,
        api: createImportApi(async (_, init) => {
          const sent = JSON.parse(String(init?.body)) as ImportSet;
          return answer === "well"
            ? Response.json(check([FANS], sent))
            : new Response("{}", { status: 500 });
        }),
        onLost() {},
      });
      page.kind("asset");
      page.identify(0);
      page.choose("Name", "asset.name");
      page.choose("Make", "left_out");
      page.choose("Place", "left_out");
      await page.settle();
      page.press("Place assets");
      const asked = one(page.tree(), "PlaceQuestion").props.preview;
      page.update({ online: false });
      await page.settle();
      assert.equal(one(page.tree(), "PlaceQuestion").props.online, false);
      assert.ok(elements(page.tree()).some((e) => nameOf(e) === "OfflineNote"));
      answer = "badly";
      page.update({ online: true });
      await page.settle();
      assert.equal(one(page.tree(), "PlaceQuestion").props.preview, asked);
      assert.equal(one(page.tree(), "PlaceQuestion").props.online, true);
    }
  });
});

describe("keys on a column's head and in a question", () => {
  const key = (k: string, more = {}) => ({
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    ...more,
  });

  it("left and right stop at the ends, and other keys don't move", () => {
    assert.equal(headMove("ArrowRight", 0, 3), 1);
    assert.equal(headMove("ArrowRight", 2, 3), 2);
    assert.equal(headMove("ArrowLeft", 0, 3), 0);
    assert.equal(headMove("ArrowDown", 0, 3), null);
  });

  it("a letter is held back, but not Space, a named key or a shortcut", () => {
    assert.equal(typesAhead(key("l")), true);
    for (const press of [key(" "), key("Enter"), key("l", { ctrlKey: true })])
      assert.equal(typesAhead(press), false);
  });

  it("C confirms, but not from a field, held down or with a modifier", () => {
    assert.equal(confirmsByKey(key("c"), false), true);
    assert.equal(confirmsByKey(key("C"), false), true);
    assert.equal(confirmsByKey(key("c"), true), false);
    for (const more of ["metaKey", "ctrlKey", "altKey", "shiftKey", "repeat"])
      assert.equal(confirmsByKey(key("c", { [more]: true }), false), false);
    assert.equal(confirmsByKey(key("e"), false), false);
  });
});

describe("with the import's own layout", () => {
  afterEach(unmountAll);

  it("each question stands beside the column it is about", async () => {
    const page = open([NINE]);
    const beside = () => one(page.tree(), "QuestionPlace").props.subjects;
    page.kind("asset");
    page.press("Decide the first one");
    assert.deepEqual(beside(), ["source"]);
    one(page.tree(), "IdentifyQuestion").props.onClose();
    page.choose("Colour", "split");
    assert.deepEqual(beside(), ["8"], "before its first answer");
    one(page.tree(), "KindValuesQuestion").props.onConfirm({
      column: 8,
      choices: [{ value: "red", kind: "asset" }],
    });
    page.press("Edit kinds");
    assert.deepEqual(beside(), ["8"]);
    page.choose("Note", "split");
    assert.deepEqual(beside(), ["7"], "over the answer of another column");
    one(page.tree(), "KindValuesQuestion").props.onClose();
    page.press("Edit kinds");
    assert.deepEqual(
      beside(),
      ["8"],
      "closing leaves the first column's answer",
    );
  });

  it("what is folded away stays folded while Hum checks, with no old number", async () => {
    const page = open([ROOMS, FANS]);
    await placeTwo(page);
    page.update({ narrow: true });
    elements(page.tree())
      .find((e) => nameOf(e) === "Select")
      ?.props.onChange({ target: { value: "whole" } });
    const facts = () => {
      const { type, props } = one(page.tree(), "ImportCountsTable");
      const drawn = elements(mount(type as Drawn["type"], props).tree());
      return {
        lines: drawn.filter((e) => e.type === "dt").length,
        folds: drawn
          .filter((e) => e.type === "details")
          .map((e) => e.props.style?.visibility ?? "seen"),
        numbers: drawn.filter(
          (e) =>
            e.type === "button" &&
            e.props.className === "ai-text-button" &&
            e.props["aria-label"],
        ).length,
      };
    };
    const { lines, folds, numbers } = facts();
    assert.ok(folds.length > 0 && numbers > 0);
    page.press("Clear placements");
    assert.deepEqual(facts(), {
      lines,
      folds: folds.map(() => "hidden"),
      numbers: 0,
    });
    await page.settle();
    assert.ok(facts().folds.every((f) => f === "seen"));
  });

  it("a kind that came in after the page was read is refused by the server, and every answer stays", async () => {
    const asked: ImportSet[] = [];
    const page = open([ROOMS, FANS], {
      api: createImportApi(async (_, init) => {
        const sent = JSON.parse(String(init?.body)) as ImportSet;
        asked.push(sent);
        const none = sent.files.find((f) =>
          f.sources.some((s) => s.mappings.some((m) => m.identify === null)),
        );
        return none
          ? Response.json(
              {
                error: "needs_identifying_column",
                source: none.file_name,
                kind: "asset",
              },
              { status: 409 },
            )
          : Response.json(check([ROOMS, FANS], sent));
      }),
    });
    page.kind("location");
    page.kind("asset");
    page.tab("location");
    page.identify(0);
    page.choose("Name", "location.name");
    page.choose("Parent", "location.parent");
    page.tab("asset");
    page.choose("Name", "asset.name");
    for (const column of ["ID", "Make", "Place"])
      page.choose(column, "left_out");
    page.identify(null);
    await page.settle();
    assert.equal(asked.length, 1);
    const note = () =>
      elements(page.tree()).find((e) => nameOf(e) === "ImportNote");
    assert.equal(
      note()?.props.title,
      "fans.csv needs a column that identifies each record",
    );
    assert.match(
      String(note()?.props.children),
      /^Assets came into Plant from an import before\. .*can’t tell which are already here\.$/,
    );
    assert.equal(page.head("Name").value, "asset.name");
    // What the server says now is asked with, and an answer it can use goes through.
    page.update({ inHum: ["asset"] });
    page.identify(0);
    await page.settle();
    assert.equal(note(), undefined);
    assert.equal(page.head("Name").value, "asset.name");
    page.press("Undo");
    await page.settle();
    const [only, ...others] = drawnIn(note()?.props.actions).filter(
      (e) => e.type === "button",
    );
    assert.equal(only?.props.children, "Leave it out");
    assert.equal(others.length, 0);
    only?.props.onClick();
    await page.settle();
    assert.equal(page.counts().new, 2, "the other file carries on");
  });
});

describe("a file with nothing to tell its records apart", () => {
  afterEach(unmountAll);
  // Every type stands in every area, twice.
  const CROSS = sourceOf(
    "cross.csv",
    [
      "Type,Area,Make",
      ...["Pump", "Fan"].flatMap((type) =>
        ["Yard", "Bay"].flatMap((area) =>
          ["Vex", "Orl"].map((make) => `${type},${area},${make}`),
        ),
      ),
    ].join("\n"),
  );
  const both = ["location", "asset"];
  const again = (page: Page) =>
    page.notes().filter(([title]) => /imported again/.test(String(title)));
  const leave = (page: Page) => {
    const note = elements(page.tree()).find((e) => nameOf(e) === "ImportNote");
    const actions = drawnIn(note?.props.actions).filter(
      (e) => e.type === "button",
    );
    assert.deepEqual(
      actions.map((e) => e.props.children),
      ["Leave it out"],
    );
    actions[0]?.props.onClick();
  };
  const buttons = (page: Page) =>
    elements(page.tree())
      .filter((e) => /hum-btn/.test(String(e.props.className)))
      .map((e) => [
        e.props.children,
        /--primary/.test(e.props.className) ? "filled" : "outlined",
      ]);

  it("is refused before any question, and the healthy file carries on", async () => {
    const page = open([CROSS, ROOMS], { inHum: both });
    assert.equal(again(page).length, 1);
    assert.equal(again(page)[0]?.[0], "cross.csv can’t be imported again");
    assert.equal(one(page.tree(), "KindQuestion").props.file, "rooms.csv");
    page.kind("location");
    page.identify(0);
    page.choose("Name", "location.name");
    page.choose("Parent", "location.parent");
    page.tab("whole");
    await page.settle();
    assert.equal(again(page).length, 1);
    assert.equal(page.counts().new, 2);
    assert.deepEqual(
      page.asked.at(-1)?.files.map((f) => f.file_name),
      ["rooms.csv"],
    );
    leave(page);
    await page.settle();
    assert.equal(again(page).length, 0);
    assert.match(String(page.said()), /cross\.csv/);
    assert.equal(page.counts().new, 2);
    page.press("Undo");
    await page.settle();
    assert.equal(again(page).length, 1, "Undo brings its line back");
    assert.equal(page.counts().new, 2);
  });

  it("alone, leaves no Import and one filled Choose files", () => {
    const page = open([CROSS], { inHum: both });
    assert.equal(again(page).length, 1);
    assert.deepEqual(buttons(page), [["Choose files", "filled"]]);
    leave(page);
    assert.equal(again(page).length, 0);
    assert.deepEqual(buttons(page), [["Choose files", "filled"]]);
    page.press("Undo");
    assert.equal(again(page).length, 1);
  });

  it("is asked like any other while an answer could still bring it in", () => {
    const twoLines = sourceOf(
      "parts.csv",
      "ID,Name,Part\nR1,Hall,belt\nR1,Hall,seal\nR2,Bay,belt\nR2,Bay,seal",
    );
    const perKind = sourceOf(
      "kinds.csv",
      "Kind,Name\nLocation,Hall\nAsset,Hall\nLocation,Bay\nAsset,Bay",
    );
    for (const [why, source, inHum] of [
      ["no import before", CROSS, []],
      ["another kind can come in", CROSS, ["asset"]],
      ["a column that names each", ROOMS, both],
      ["two lines for each record", twoLines, both],
      ["a name for each once the kinds are apart", perKind, both],
    ] as const) {
      const page = open([source], { inHum: [...inHum] });
      assert.equal(again(page).length, 0, why);
      page.kind("asset");
      assert.equal(again(page).length, 0, why);
      unmountAll();
    }
  });
});
