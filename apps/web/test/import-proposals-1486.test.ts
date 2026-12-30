import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  AI_FEATURES,
  type AiSettingsView,
  aiFeatureRows,
  type ImportKind,
  type ImportPreview,
  type ImportProposalsRequest,
  parseImportProposals,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import {
  type Draft,
  draftOf,
  requestOf,
  sourceQuestions,
} from "../src/import-model.ts";
import { proposalCopy } from "../src/import-proposals-copy.ts";
import { askedId } from "../src/import-proposals-id.ts";
import * as model from "../src/import-proposals-model.ts";
import { noSupply } from "../src/import-supply.ts";
import {
  button,
  type Drawn,
  elements,
  type Mounted,
  mount,
  unmountAll,
} from "./drive-component.ts";

const { ImportPage } = await import("../src/import/ImportPage.tsx");
const { ImportStart } = await import("../src/import/ImportStart.tsx");
const { OpenImport } = await import("../src/import/OpenImport.tsx");
const { ProposalStatus } = await import("../src/import/ProposalNotes.tsx");

const settle = () => new Promise((done) => setTimeout(done, 5));

const OFF = {
  mode: "on",
  status: { kind: "ready", provider: { id: "p", label: "Plant model" } },
  features: { import_matching: false },
  import_disclosure: null,
} as unknown as AiSettingsView;
const view = (changes: object = {}) =>
  ({
    ...OFF,
    features: { import_matching: true },
    import_disclosure: "shown",
    ...changes,
  }) as AiSettingsView;

const source = (name: string, sheet: string | null, ...rows: string[]) => ({
  source: {
    name,
    sheet,
    rows: rows.map((cells, i) => ({ row: i + 1, cells: cells.split(",") })),
  },
  upload: { file_name: name.split(" › ")[0] ?? name, file: "QQ==" },
});
const PUMPS = () =>
  source("pumps.csv", null, "ID,Name,Area,Steps", "P1,Fan,Bay,x", "P2,Belt,,");
type Item = ReturnType<typeof source>;

interface Proposed {
  kinds?: ImportKind[] | null;
  split?: object;
  columns?: Record<number, string[] | "cant_place" | "procedure">;
  reason?: string;
}
/** The server's answer about these files, as the route words it. */
function answerTo(
  { id, files }: Pick<ImportProposalsRequest, "id" | "files">,
  items: readonly Item[],
  proposed: Record<string, Proposed>,
) {
  return {
    id,
    outcome: "proposals",
    why: null,
    proposals: id,
    offer: { try_again: false, by_hand: true },
    files: files.map((file, f) => ({
      id: `f${f + 1}`,
      system: { name: "UpKeep", reason: "Its headings." },
      sheets: file.sources.map(({ sheet, header_row, skip, matches }, s) => {
        const item = items.find(
          (i) =>
            i.upload.file_name === file.file_name && i.source.sheet === sheet,
        );
        const said = proposed[item?.source.name ?? ""];
        const asked = !skip && !matches && said;
        const heads =
          item?.source.rows.find((r) => r.row === header_row)?.cells ?? [];
        const reason = said?.reason ?? "The heading says so.";
        return {
          id: `f${f + 1}s${s + 1}`,
          sheet,
          header_row,
          state: skip ?? (matches ? "mapped" : asked ? "asked" : "by_hand"),
          problem: null,
          confirmed: [],
          mapped: null,
          kinds:
            asked && said.kinds !== undefined
              ? said.kinds
                ? { group: "needs_a_look", values: said.kinds, reason }
                : { group: "cant_place" }
              : null,
          split: (asked && said.split) || null,
          columns: heads.map((heading, index) => {
            const has = asked ? said.columns?.[index] : undefined;
            return {
              index,
              id: `f${f + 1}s${s + 1}c${index + 1}`,
              heading,
              proposal: Array.isArray(has)
                ? { group: "needs_a_look", values: has, reason }
                : has === "cant_place"
                  ? { group: has }
                  : null,
              manual: has === "procedure" ? has : null,
            };
          }),
        };
      }),
    })),
  };
}

const sheetsOf = (items: readonly Item[]) =>
  new Map(items.map((i) => [i.upload, [i.source.sheet]]));

function setOf(
  items: readonly Item[],
  proposed: Record<string, Proposed>,
  drafts = items.map((i) => draftOf(i, 1)),
): { set: model.ProposalSet; drafts: Draft[] } {
  const asked = model.askOf(drafts, sheetsOf(items), "s1");
  assert.ok(asked);
  return {
    drafts,
    set: {
      asked,
      read: parseImportProposals(answerTo(asked, items, proposed)),
    },
  };
}
const textOf = (node: unknown): string =>
  Array.isArray(node)
    ? node.map(textOf).join("")
    : node && typeof node === "object" && "props" in node
      ? textOf((node as Drawn).props.children)
      : typeof node === "string"
        ? node.replace(/[\u2066-\u2069]/g, "")
        : "";
const NONE: model.Rejected = new Set();
const NAMED = {
  "pumps.csv": {
    kinds: ["asset" as const],
    columns: {
      1: ["asset.name"],
      2: ["asset.location"],
      3: "procedure" as const,
    },
  },
};

describe("what the page says it sends (#1486)", () => {
  it("is AI settings' own line, and only while matching would send something", () => {
    const on = model.disclosureOf(view());
    const row = aiFeatureRows(view()).find(
      (r) => r.feature === "import_matching",
    );
    assert.equal(on?.sends, row?.detail);
    assert.equal(on?.provider, "Plant model");
    for (const off of [
      OFF,
      view({ features: {} }),
      view({ mode: "off", status: { kind: "off" } }),
      view({
        status: {
          kind: "unavailable",
          reason: "unreachable",
          provider: { id: "p", label: "Plant model" },
        },
      }),
    ])
      assert.equal(model.disclosureOf(off), null);
  });

  it("no longer holds for another provider or other words", () => {
    const told = model.disclosureOf(view());
    assert.ok(told);
    assert.ok(model.sameDisclosure(told, { ...told }));
    assert.ok(!model.sameDisclosure(told, null));
    assert.ok(!model.sameDisclosure(told, { ...told, id: "q" }));
    assert.ok(!model.sameDisclosure(told, { ...told, sends: "More." }));
  });
});

describe("what is asked", () => {
  it("keeps sent headings after omission, including unmatched but not manual columns", () => {
    const history = source("history.csv", null, "ID,Remedy", "R7,Align");
    const { set, drafts } = setOf([history, PUMPS()], {
      "history.csv": { columns: { 0: "cant_place" } },
      ...NAMED,
    });
    assert.ok(model.covers(set.asked, drafts.slice(1)));
    assert.deepEqual(model.sentHeadings(set), [
      { id: "f1s1", file: "history.csv", headings: ["ID"] },
      { id: "f2s1", file: "pumps.csv", headings: ["Name", "Area"] },
    ]);
  });

  it("shows only dispatched headings beside a local PM proposal", () => {
    const item = source("plans.csv", null, "Title,Interval days", "Service,14");
    const { set } = setOf([item], {});
    const answer = answerTo(set.asked, [item], {
      "plans.csv": {
        kinds: ["pm"],
        columns: { 0: ["pm.title"], 1: ["pm.interval_days"] },
      },
    });
    const interval = answer.files[0]?.sheets[0]?.columns[1];
    assert.ok(interval);
    Object.assign(interval, { localOnly: true });
    assert.deepEqual(
      model.sentHeadings({ ...set, read: parseImportProposals(answer) }),
      [{ id: "f1s1", file: "plans.csv", headings: ["Title"] }],
    );
    assert.throws(() =>
      parseImportProposals(
        JSON.parse(
          JSON.stringify(answer).replace("pm.interval_days", "pm.steps"),
        ),
      ),
    );
  });

  it("pairs each answer with its own upload when workbook names repeat", () => {
    const a = source("data.xlsx › Parts", "Parts", "ID", "P1");
    const b = source("data.xlsx › Assets", "Assets", "Name", "Pump");
    const { set } = setOf([a, b], {
      [a.source.name]: { columns: { 0: "cant_place" } },
      [b.source.name]: { columns: { 0: ["asset.name"] } },
    });
    assert.deepEqual(model.sentHeadings(set), [
      { id: "f1s1", file: a.source.name, headings: ["ID"] },
      { id: "f2s1", file: b.source.name, headings: ["Name"] },
    ]);
  });

  it("waits for every header row, and names each sheet Hum read once", () => {
    const pumps = source("a.xlsx › Pumps", "Pumps", "ID,Name", "1,Fan");
    const beds = {
      ...source("a.xlsx › Beds", "Beds", "Title,", "ID,Name", "2,Bed"),
      upload: pumps.upload,
    };
    const sheets = new Map([[pumps.upload, ["Cover", "Pumps", "Beds"]]]);
    const first = draftOf(pumps, 1);
    assert.equal(model.askOf([first, draftOf(beds, null)], sheets, "i"), null);
    const both = model.askOf([first, draftOf(beds, 2)], sheets, "i");
    assert.deepEqual(both?.files, [
      {
        ...pumps.upload,
        sources: [
          { sheet: "Cover", header_row: null, skip: "left_out" },
          { sheet: "Pumps", header_row: 1 },
          { sheet: "Beds", header_row: 2 },
        ],
      },
    ]);
  });

  it("names saved matches, and asks nothing when they cover every file", () => {
    const [a, b] = [PUMPS(), source("b.csv", null, "ID,Name", "1,Fan")];
    const saved = {
      id: "m1",
      name: "Set",
      updated_at: "",
      version: 1,
      headers: ["ID", "Name"],
      mappings: [],
    };
    const drafts = [draftOf(a, 1), draftOf(b, 1, [saved])];
    const asked = model.askOf(drafts, sheetsOf([a, b]), "i");
    assert.deepEqual(asked?.files[1]?.sources, [
      { sheet: null, header_row: 1, matches: "m1" },
    ]);
    assert.equal(model.askOf(drafts.slice(1), sheetsOf([b]), "i"), null);
    assert.equal(
      model.askOf([draftOf(b, 1, [saved, saved])], sheetsOf([b]), "i"),
      null,
      "two sets fit, and nobody has said which",
    );
  });

  it("still covers fewer files and a saved set used since, but not another header row", () => {
    const [a, b] = [
      PUMPS(),
      source("b.csv", null, "ID,Name", "Q,Fan", "2,Bed"),
    ];
    const { set, drafts } = setOf([a, b], {});
    const [one, two] = drafts as [Draft, Draft];
    const saved = {
      ...two,
      saved: {
        id: "m",
        name: "",
        updated_at: "",
        version: 1,
        headers: [],
        mappings: [],
      },
    };
    for (const now of [[one], [one, saved]])
      assert.ok(
        model.covers(set.asked, now) && model.fitsImport(set.asked, now),
      );
    for (const changed of [draftOf(b, 2), { ...two, table: null }]) {
      assert.ok(!model.covers(set.asked, [one, changed]));
      assert.ok(!model.fitsImport(set.asked, [one, changed]));
      assert.equal(model.sheetFor(set, changed), null);
    }
    const mapped = setOf([a, b], {}, [one, saved]).set;
    assert.ok(model.fitsImport(mapped.asked, [one, two]));
    assert.ok(
      !model.covers(mapped.asked, [one, two]),
      "it was never asked about",
    );
  });
});

describe("a proposal beside the person's own choices", () => {
  const holdsOf = (proposed: Proposed, rejected = NONE) => {
    const { set, drafts } = setOf([PUMPS()], { "pumps.csv": proposed });
    return model.holdsAsk(set, drafts[0] as Draft, rejected);
  };

  it("says what a sheet holds only while nobody has", () => {
    const reason = "The heading says so.";
    assert.deepEqual(holdsOf({ kinds: ["asset"] }), {
      about: "kinds",
      values: ["asset"],
      reason,
    });
    assert.deepEqual(holdsOf({ kinds: null }), { about: "cant_place" });
    const { set, drafts } = setOf([PUMPS()], NAMED);
    const draft = drafts[0] as Draft;
    const mine = { ...draft, ...model.readAs(draft, ["location"]) };
    assert.equal(model.holdsAsk(set, mine, NONE), null);
    const no = new Set([model.rejectionOf(draft, null, null)]);
    assert.equal(model.holdsAsk(set, draft, no), null);
  });

  it("decides nothing by itself", () => {
    const { drafts } = setOf([PUMPS()], NAMED);
    const draft = drafts[0] as Draft;
    assert.deepEqual(draft.matches, []);
    const read = { ...draft, ...model.readAs(draft, ["asset"]) };
    assert.equal(sourceQuestions(read).length, 5);
    assert.equal(requestOf([read]), null);
  });

  it("puts each column in a group, and none is sure", () => {
    const { set, drafts } = setOf([PUMPS()], {
      "pumps.csv": {
        kinds: ["asset"],
        columns: {
          0: "cant_place",
          1: ["asset.name"],
          2: ["location.name"],
          3: "procedure",
        },
      },
    });
    const draft = drafts[0] as Draft;
    const read = { ...draft, ...model.readAs(draft, ["asset"]) };
    const asks = [0, 1, 2, 3].map((i) =>
      model.columnAsk(set, read, "asset", i, NONE),
    );
    assert.deepEqual(
      asks.map((a) => a && [a.state, model.groupOf(a)]),
      [
        ["cant_place", "cant_place"],
        ["proposed", "needs_a_look"],
        ["cant_place", "cant_place"],
        ["procedure", "by_hand"],
      ],
      "a field of another kind has no place here",
    );
    const words = readFileSync(
      new URL("../../../packages/i18n/src/messages/en/web.ts", import.meta.url),
      "utf8",
    )
      .split('\n  "')
      .filter((entry) => entry.startsWith("web.import.ai."));
    assert.ok(words.length > 40);
    for (const entry of words) assert.doesNotMatch(entry, /\bsure\b|certain/i);
  });

  it("gives way to a column the person decided, whenever the answer comes", () => {
    const { set, drafts } = setOf([PUMPS()], NAMED);
    const draft = drafts[0] as Draft;
    const read = { ...draft, ...model.readAs(draft, ["asset"]) } as Draft;
    const mine = {
      ...read,
      matches: model.fillColumn(read, "asset", 1, [
        { kind: "asset", field: "make" },
      ]),
    };
    assert.equal(model.columnAsk(set, mine, "asset", 1, NONE), null);
    assert.equal(model.openProposals(set, [mine], NONE).columns, 1);
  });

  it("doesn't fill a field another column has", () => {
    const { set, drafts } = setOf([PUMPS()], {
      "pumps.csv": {
        kinds: ["asset"],
        columns: { 1: ["asset.name"], 2: ["asset.name"] },
      },
    });
    const draft = drafts[0] as Draft;
    const read = { ...draft, ...model.readAs(draft, ["asset"]) } as Draft;
    const ask = model.columnAsk(set, read, "asset", 1, NONE);
    assert.ok(ask?.state === "proposed");
    const next = {
      ...read,
      matches: model.fillColumn(read, "asset", 1, ask.fields),
    };
    const taken = model.columnAsk(set, next, "asset", 2, NONE);
    assert.equal(taken?.state === "taken" && taken.by, 1);
  });

  it("fills one column for two kinds, and leaves the identifying one alone", () => {
    const { set, drafts } = setOf([PUMPS()], {
      "pumps.csv": {
        kinds: ["location", "asset"],
        columns: { 2: ["location.name", "asset.location"] },
      },
    });
    const draft = drafts[0] as Draft;
    const read = {
      ...draft,
      ...model.readAs(draft, ["asset", "location"]),
    } as Draft;
    assert.deepEqual(
      read.matches.map((m) => m.kind),
      ["location", "asset"],
    );
    const ask = model.columnAsk(set, read, "location", 2, NONE);
    assert.ok(ask?.state === "proposed");
    assert.deepEqual(
      model
        .fillColumn(read, "location", 2, ask.fields)
        .map((m) => m.columns[2]),
      ["name", "location"],
    );
    const [places, machines] = read.matches as [
      Draft["matches"][0],
      Draft["matches"][0],
    ];
    const identified = {
      ...read,
      matches: [
        { ...places, identify: 0, columns: places.columns.with(0, "left_out") },
        machines,
      ],
    };
    const filled = model.fillColumn(identified, "location", 0, [
      { kind: "asset", field: "name" },
    ]);
    assert.equal(filled[0]?.identify, 0);
    assert.equal(filled[1]?.columns[0], "name");
  });

  it("asks about a split per kind, and wants an answer for blank rows", () => {
    const item = source(
      "mix.csv",
      null,
      "Kind,Name",
      "Location,Bay",
      "Asset,Fan",
      ",Odd",
    );
    const split = {
      group: "needs_a_look",
      column: 0,
      choices: [
        { value: "Location", kind: "location" },
        { value: "Asset", kind: "asset" },
      ],
      blank: 1,
      reason: "kind_words",
    };
    const { set, drafts } = setOf([item], {
      "mix.csv": {
        kinds: ["location", "asset"],
        split,
        columns: { 1: ["location.name", "asset.name"] },
      },
    });
    const draft = drafts[0] as Draft;
    const holds = model.holdsAsk(set, draft, NONE);
    assert.ok(holds?.about === "split");
    assert.equal(model.splitWith(holds.split, null), null);
    const chosen = model.splitWith(holds.split, "left_out");
    assert.ok(chosen);
    const read = { ...draft, ...model.readSplit(draft, chosen) } as Draft;
    const no = new Set([model.rejectionOf(read, "asset", 1)]);
    const state = (kind: ImportKind) =>
      model.columnAsk(set, read, kind, 1, no)?.state;
    assert.deepEqual(
      [state("location"), state("asset")],
      ["proposed", "rejected"],
    );
    assert.equal(model.columnAsk(set, read, "asset", 0, no), null);
    assert.equal(
      model.splitWith({ ...holds.split, blank: 0 }, null)?.choices.length,
      2,
    );
  });

  it("goes on to the next question, then back to the first one left", () => {
    const { drafts } = setOf([PUMPS()], NAMED);
    const draft = drafts[0] as Draft;
    const read = { ...draft, ...model.readAs(draft, ["asset"]) } as Draft;
    const left = sourceQuestions(read).map((q) => ({ d: read, ...q }));
    const after = (index: number) =>
      model.questionAfter(left, { source: "pumps.csv", kind: "asset", index })
        ?.target;
    assert.deepEqual([after(0), after(3)], [1, "identify"]);
  });
});

describe("reading the answer", () => {
  it("takes no field, kind or group it doesn't know", () => {
    const item = PUMPS();
    const { set } = setOf([item], NAMED);
    const good = answerTo(set.asked, [item], NAMED);
    assert.equal(parseImportProposals(good).proposals, "s1");
    const spoil = (from: string, to: string) =>
      assert.throws(
        () =>
          parseImportProposals(
            JSON.parse(JSON.stringify(good).replace(from, to)),
          ),
        from,
      );
    spoil('"asset.name"', '"asset.owner"');
    spoil('"needs_a_look"', '"sure"');
    spoil('"UpKeep"', '"Another"');
    spoil('"proposals":"s1"', '"proposals":null');
    spoil('"procedure"', '"why"');
  });

  it("keeps the offer a refusal makes", async () => {
    const api = createImportApi(async () =>
      Response.json(
        {
          error: "id_taken",
          offer: { try_again: true, by_hand: true },
          files: [],
        },
        { status: 409 },
      ),
    );
    const result = await api.propose(
      "s",
      { id: "i", disclosure: "shown", sends: [], files: [] },
      new AbortController().signal,
    );
    assert.deepEqual(!result.ok && result.error, {
      error: "id_taken",
      offer: { try_again: true, by_hand: true },
    });
  });
});

describe("what lets the page ask", () => {
  const input = (page: Mounted) =>
    elements(page.tree()).find((e) => e.type === "input")?.props;
  const picks = (page: Mounted) =>
    input(page)?.onChange({ target: { files: ["tern.csv"], value: "" } });

  it("shows the AI disclosure before both ways to give Hum files", () => {
    const sent = { type: "section", props: {} };
    const page = mount(ImportStart as Drawn["type"], {
      siteName: "Osier Plant",
      online: true,
      past: { kind: "loaded", batches: [] },
      asks: true,
      sent,
    });
    const tree = page.tree();
    const nodes = elements(tree);
    const notice = nodes.indexOf(sent);
    assert.ok(notice >= 0);
    assert.ok(notice < nodes.findIndex((node) => node.props.onDrop));
    assert.ok(notice < nodes.indexOf(button(tree, "Choose files")));
  });

  it("is the words shown when the person began to choose, not when they finished", () => {
    for (const [atOpen, atChoice] of [
      [true, true],
      [false, true],
      [true, false],
      [false, false],
    ]) {
      const heard: boolean[] = [];
      const props = {
        heading: { current: null },
        siteName: "Osier Plant",
        online: true,
        reading: null,
        problem: null,
        past: { kind: "loaded", batches: [] },
        asks: atOpen,
        onFiles: (_: unknown, told: boolean) => heard.push(told),
        onOpen: () => {},
        onRetry: () => {},
      };
      const page = mount(ImportStart as Drawn["type"], props);
      button(page.tree(), "Choose files").props.onClick();
      page.update({ ...props, asks: atChoice });
      picks(page);
      assert.deepEqual(heard, [atOpen && atChoice]);
    }
  });

  it("is what this page showed for this site, and nothing when the state can't be read", async () => {
    const gateAfter = async (
      first: () => unknown,
      later: () => unknown = first,
      began?: boolean,
    ) => {
      let read = first;
      const site = { id: "s1", code: "OP1", name: "Osier Plant" };
      const page = mount(ImportPage as Drawn["type"], {
        session: { sites: [site], currentSiteCode: "OP1" },
        organisation: "Reed Foods",
        api: {
          list: async () => ({ ok: true, value: [] }),
          matches: async () => ({ ok: true, value: [] }),
          read: async () => ({
            ok: true,
            value: [source("tern.csv", null, "Name,Area", "Tern,Bay").source],
          }),
        },
        ai: { settings: async () => read() },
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
      page.tree();
      await settle();
      read = later;
      const start = () => {
        const found = elements(page.tree()).find((e) => e.type === ImportStart);
        assert.ok(found, "Start is drawn");
        return found.props;
      };
      const { asks } = start();
      start().onFiles([new File(["Name\nTern"], "tern.csv")], began ?? asks);
      await settle();
      await settle();
      const open = elements(page.tree()).find((e) => e.type === OpenImport);
      assert.ok(open, "the file opens");
      return open.props.gate;
    };
    const target = new EventTarget();
    Object.assign(globalThis, { window: target });
    try {
      const on = () => ({ ok: true, value: view() });
      const off = () => ({ ok: true, value: OFF });
      assert.deepEqual(
        (await gateAfter(on))?.disclosed,
        model.disclosureOf(view()),
      );
      assert.equal(await gateAfter(off), null);
      assert.equal(await gateAfter(off, on), null);
      assert.equal(
        await gateAfter(on, on, false),
        null,
        "the person began before the words were there",
      );
      assert.equal(
        await gateAfter(() => ({
          ok: false,
          error: { error: "server_error" },
        })),
        null,
      );
    } finally {
      unmountAll();
      Reflect.deleteProperty(globalThis, "window");
    }
  });
});

describe("the id this tab asks with", () => {
  const files = (cell: string) => [
    {
      file_name: "tern.csv",
      file: Buffer.from(cell).toString("base64"),
      sources: [{ sheet: null, header_row: 1 }],
    },
  ];
  const tab = () => {
    const kept = new Map<string, string>();
    return {
      kept,
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    };
  };

  it("is the same for the same files after a reload, and keeps nothing they hold", async () => {
    const store = tab();
    const ask = (id: string, cell: string, site = "s1", sends = "words") =>
      askedId(store, site, sends, { id, files: files(cell) });
    assert.equal(await ask("one", "zebraquartz"), "one");
    assert.equal(await ask("two", "zebraquartz"), "one");
    const kept = JSON.stringify([...store.kept]);
    assert.doesNotMatch(kept, /tern|zebraquartz|words/);
    assert.equal(await ask("three", "another file"), "three");
    assert.equal(await ask("four", "another file", "s2"), "four");
    assert.equal(await ask("five", "another file", "s2", "others"), "five");
  });

  it("is new when the person asks again on purpose, or nothing can be kept", async () => {
    const store = tab();
    const asked = { id: "one", files: files("a") };
    await askedId(store, "s1", "words", asked);
    const again = { ...asked, id: "two" };
    assert.equal(await askedId(store, "s1", "words", again, true), "two");
    assert.equal(await askedId(store, "s1", "words", asked), "two");
    assert.equal(await askedId(undefined, "s1", "words", asked), "one");
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
    };
    assert.equal(await askedId(full, "s1", "words", asked), "one");
  });
});

describe("the open import with the AI", () => {
  afterEach(unmountAll);
  const READY: ImportPreview = {
    outcomes: [],
    counts: {
      new: 2,
      refreshed: 0,
      no_change: 0,
      skipped: 0,
      left_out: 0,
      error: 0,
    },
    missing: [],
    digest: "d",
  };
  type Reply = (
    request: ImportProposalsRequest,
  ) => Response | Promise<Response>;

  function openWith({
    items = [PUMPS()],
    proposed = NAMED as Record<string, Proposed>,
    reply,
    settings = () => view(),
    asks = true,
    sets = [] as unknown[],
    run = () => Response.json({ error: "nothing_new" }, { status: 409 }),
  }: {
    items?: Item[];
    proposed?: Record<string, Proposed>;
    reply?: Reply;
    settings?: () => AiSettingsView;
    asks?: boolean;
    sets?: unknown[];
    run?: () => Response | Promise<Response>;
  } = {}) {
    const sent: { body: ImportProposalsRequest; signal: AbortSignal }[] = [];
    const runs: Record<string, unknown>[] = [];
    const said: string[] = [];
    const lost: string[] = [];
    const api = createImportApi(async (url, init) => {
      const body = JSON.parse(String(init?.body));
      if (String(url).endsWith("/preview")) return Response.json(READY);
      if (String(url).endsWith("/proposals")) {
        sent.push({ body, signal: init?.signal as AbortSignal });
        return reply
          ? reply(body)
          : Response.json(answerTo(body, items, proposed));
      }
      runs.push(body);
      return run();
    });
    const disclosed = model.disclosureOf(view());
    const props = {
      siteId: "site",
      siteName: "Plant",
      supply: { ask: () => {} },
      supplied: noSupply,
      when: (iso: string) => iso,
      sets,
      open: { items, issues: [] },
      api,
      online: true,
      compact: false,
      narrow: false,
      heading: { current: null },
      onSay: (words: string) => said.push(words),
      onLost: (error: string) => lost.push(error),
      onDone: () => {},
      gate: asks
        ? {
            disclosed,
            sheets: sheetsOf(items),
            ai: { settings: async () => ({ ok: true, value: settings() }) },
          }
        : null,
    };
    const page = mount(OpenImport as Drawn["type"], props);
    const find = (name: string) =>
      elements(page.tree()).find(
        (e) => typeof e.type === "function" && e.type.name === name,
      )?.props;
    const get = (name: string) => {
      const props = find(name);
      assert.ok(props, `${name} is drawn`);
      return props;
    };
    const state = () => get("ProposalStatus").proposals.state?.is;
    const kind = (k: ImportKind) => {
      const holds = find("HoldsQuestion");
      const asked = holds
        ? elements(holds.byHand)[0]
        : elements(page.tree()).find(
            (e) =>
              typeof e.type === "function" && e.type.name === "KindQuestion",
          );
      assert.ok(asked);
      asked.props.onKind(k);
      page.tree();
    };
    const press = (label: string) => {
      const found = elements(page.tree()).find(
        (e) => e.type === "button" && textOf(e).startsWith(label),
      );
      assert.ok(found, `a ${label} button`);
      found.props.onClick();
    };
    const identify = () => {
      press("Decide the first one");
      get("IdentifyQuestion").onConfirm(0);
    };
    /** Every question from Hum, in the order it asks them. */
    const answerAll = (how: (props: Drawn["props"]) => void) => {
      for (let turn = 0; turn < 20 && find("ColumnQuestion"); turn++)
        how(get("ColumnQuestion"));
    };
    /** The field in a column's own head. */
    const head = (label: string, value: string) =>
      elements(get("RecordGrid").columns.map((c: Drawn["props"]) => c.head))
        .find((e) => e.props["aria-label"] === `What ${label} holds`)
        ?.props.onChange({ target: { value } });
    const importNow = async () => {
      page.tree();
      await settle();
      press("Import 2 assets");
      const props = get("Modal");
      await props.onSubmit({ preventDefault: () => {} });
      page.tree();
    };
    page.tree();
    return {
      page,
      props,
      api,
      sent,
      runs,
      said,
      /** What the live region holds now. */
      heard: () => {
        page.tree();
        return said.at(-1);
      },
      lost,
      find,
      get,
      state,
      kind,
      press,
      identify,
      answerAll,
      importNow,
      head,
    };
  }
  const byGroup = (props: Drawn["props"]) =>
    props.ask.state === "proposed"
      ? props.onConfirm(props.ask.fields)
      : props.onConfirm([]);

  it("asks nothing when the page said nothing is sent", async () => {
    const at = openWith({ asks: false });
    await settle();
    assert.equal(at.find("HoldsQuestion"), undefined);
    at.kind("asset");
    at.identify();
    at.head("Name", "asset.name");
    at.press("2 to decide");
    at.get("DecideList").onLeaveRest();
    await at.importNow();
    assert.ok(!("proposals" in (at.runs[0] ?? {})));
    assert.deepEqual(at.sent, []);
  });

  it("asks nothing when the settings changed after the page spoke", async () => {
    for (const [now, is] of [
      [OFF, "off"],
      [
        view({
          status: { kind: "ready", provider: { id: "q", label: "Other" } },
        }),
        "changed",
      ],
      // The same provider by name, at another address.
      [view({ import_disclosure: "moved" }), "changed"],
      [
        view({
          status: {
            kind: "unavailable",
            reason: "unreachable",
            provider: { id: "p", label: "Plant model" },
          },
        }),
        "down",
      ],
    ] as const) {
      const at = openWith({ settings: () => now });
      await settle();
      assert.equal(at.state(), is);
      assert.deepEqual(at.sent, []);
      at.kind("asset");
      assert.ok(at.find("RecordGrid"), "the rest goes by hand");
    }
  });

  it("confirms each PM column once for both rows, leaving safety to the person", async () => {
    const items = [
      source(
        "plans.csv",
        null,
        "ID,Title,Asset,Interval days,Steps",
        "A,Service,Press,14,Isolate",
        "B,Wash,Mill,7,Wait",
      ),
    ];
    const at = openWith({
      items,
      proposed: {
        "plans.csv": {
          kinds: ["pm"],
          columns: {
            1: ["pm.title"],
            2: ["pm.asset"],
            3: ["pm.interval_days"],
            4: "procedure",
          },
        },
      },
    });
    await settle();
    const holds = at.get("HoldsQuestion");
    assert.deepEqual(holds.ask.values, ["pm"]);
    holds.onRead(holds.ask.values);
    at.identify();
    for (const field of ["title", "asset", "interval_days"]) {
      const q = at.get("ColumnQuestion");
      assert.deepEqual(q.ask.fields, [{ kind: "pm", field }]);
      q.onConfirm(q.ask.fields);
    }
    const safety = at.get("ColumnQuestion");
    assert.equal(safety.ask.state, "procedure");
    safety.onConfirm([{ kind: "pm", field: "steps" }]);
    at.page.tree();
    await settle();
    assert.equal(at.runs.length, 0);
    at.press("Import 2 PMs");
    await at.get("Modal").onSubmit({ preventDefault: () => {} });
    assert.equal(at.runs[0]?.proposals, at.sent[0]?.body.id);
    assert.equal(at.sent.length, 1);
  });

  it("asks once, then takes each answer as the person gives it", async () => {
    const at = openWith();
    assert.equal(at.state(), "waiting");
    await settle();
    assert.equal(at.sent.length, 1);
    assert.equal(at.sent[0]?.body.disclosure, "shown");
    // The words of this very page, which the server compares with its own.
    assert.deepEqual(
      at.sent[0]?.body.sends.map(([, label]: string[]) => label).join(),
      AI_FEATURES.import_matching.sends.map(({ label }) => label).join(),
    );
    const holds = at.get("HoldsQuestion");
    assert.equal(holds.ask.about, "kinds");
    assert.equal(holds.hint.name, "UpKeep");
    holds.onRead(holds.ask.values);
    assert.equal(at.heard(), "pumps.csv is read as Assets.");
    assert.ok(button(at.page.tree(), "5 to decide"));
    assert.ok(button(at.page.tree(), "Import").props.disabled);
    at.identify();
    const first = at.get("ColumnQuestion");
    assert.deepEqual([first.index, first.ask.state], [1, "proposed"]);
    first.onConfirm(first.ask.fields);
    assert.equal(at.heard(), "Name is Name.");
    const second = at.get("ColumnQuestion");
    assert.equal(second.index, 2);
    second.onReject();
    assert.equal(at.get("ColumnQuestion").ask.state, "rejected");
    assert.ok(
      button(at.page.tree(), "Import").props.disabled,
      "it still needs an answer",
    );
    at.answerAll((p) => p.onConfirm([]));
    await at.importNow();
    assert.equal(at.sent.length, 1);
    assert.equal(at.runs[0]?.proposals, at.sent[0]?.body.id);
  });

  it("tells the server only the field used, so a rejected column given the same field reads as accepted", async () => {
    const run = async (rejectFirst: boolean) => {
      const at = openWith();
      await settle();
      at.get("HoldsQuestion").onRead(["asset"]);
      at.identify();
      const { fields } = at.get("ColumnQuestion").ask;
      if (rejectFirst) at.get("ColumnQuestion").onReject();
      at.get("ColumnQuestion").onConfirm(fields);
      at.answerAll((p) => p.onConfirm([]));
      await at.importNow();
      const { id: _, proposals, ...rest } = at.runs[0] ?? {};
      assert.ok(proposals);
      return rest;
    };
    assert.deepEqual(await run(true), await run(false));
  });

  it("takes back the last answer, and only until the next one", async () => {
    const at = openWith();
    await settle();
    at.get("HoldsQuestion").onReject();
    assert.equal(at.get("HoldsQuestion").ask, null);
    at.get("LastAnswer").onUndo();
    assert.equal(at.get("HoldsQuestion").ask.about, "kinds");
    at.kind("asset");
    assert.equal(at.get("LastAnswer").last, null);
    at.identify();
    byGroup(at.get("ColumnQuestion"));
    assert.equal(at.get("LastAnswer").last, "Name is Name.");
    at.get("LastAnswer").onUndo();
    assert.deepEqual(
      [at.get("ColumnQuestion").index, at.get("ColumnQuestion").ask.state],
      [1, "proposed"],
    );
  });

  it("keeps the spoken line only while it holds", async () => {
    const at = openWith();
    await settle();
    assert.equal(
      at.heard(),
      "The AI’s proposals are in. Say what each file holds first.",
    );
    at.get("HoldsQuestion").onReject();
    assert.equal(at.heard(), "Proposal for pumps.csv rejected.");
    at.get("LastAnswer").onUndo();
    assert.equal(at.heard(), "Undone.");
    at.kind("asset");
    assert.equal(at.heard(), "", "the next action ends it");
    at.identify();
    byGroup(at.get("ColumnQuestion"));
    assert.equal(at.heard(), "Name is Name.");
    at.page.update({ ...at.props, online: false });
    assert.equal(at.heard(), "", "an outage ends it");
    at.page.update({ ...at.props, online: true });
    assert.equal(at.heard(), "", "and it isn't said again");
    byGroup(at.get("ColumnQuestion"));
    assert.notEqual(at.heard(), "");
    unmountAll();
    assert.equal(at.said.at(-1), "", "leaving ends it");
  });

  it("ends what it shows and says at the next action, and never brings it back", async () => {
    const sheet = (name: string) =>
      source(name, null, "ID,Name,Quantity,Unit cost", "P1,Seal,4,2");
    const parts = {
      kinds: ["part" as const],
      columns: {
        1: ["part.name"],
        2: ["part.quantity"],
        3: ["part.unit_cost"],
      },
    };
    const at = openWith({
      items: [sheet("one.csv"), sheet("two.csv")],
      proposed: { "one.csv": parts, "two.csv": parts },
    });
    await settle();
    /** What shows and what a screen reader hears, which are the same line. */
    const line = () => {
      const heard = at.heard();
      assert.equal(at.get("LastAnswer").last ?? "", heard);
      return heard;
    };
    const drawn = (name: string, label?: string) => {
      const found = elements(at.page.tree()).find(
        (e) =>
          typeof e.type === "function" &&
          e.type.name === name &&
          (!label || e.props["aria-label"] === label),
      );
      assert.ok(found, label ?? name);
      return found.props;
    };
    const file = (value: string) =>
      drawn("Select", "File or sheet").onChange({ target: { value } });
    const tab = (key: string) => drawn("Tabs").onSelectionChange(key);
    const ask = (index: number, name = "one.csv") => {
      for (;;) {
        const { draft, index: shown, onMove } = at.get("ColumnQuestion");
        if (shown === index && draft.source.name === name) return;
        onMove(1);
      }
    };

    at.get("HoldsQuestion").onRead(["part"]);
    assert.equal(line(), "one.csv is read as Parts.", "beside the next file");
    at.get("HoldsQuestion").onRead(["part"]);
    assert.equal(line(), "two.csv is read as Parts.");
    at.identify();
    ask(2);
    assert.equal(line(), "");
    byGroup(at.get("ColumnQuestion"));
    assert.equal(line(), "Quantity is Opening quantity.");
    assert.equal(at.get("ColumnQuestion").index, 3, "beside the next question");
    for (const name of ["two.csv", "one.csv", "two.csv", "one.csv"]) {
      file(name);
      assert.equal(line(), "", `on ${name}`);
    }

    const elsewhere: [string, () => void, () => void][] = [
      ["another tab", () => tab("whole"), () => tab("part")],
      [
        "another filter",
        () => drawn("SheetFoot").onFilter("error"),
        () => drawn("SheetFoot").onFilter("all"),
      ],
      [
        "another question",
        () => at.get("ColumnQuestion").onMove(1),
        () => at.get("ColumnQuestion").onMove(-1),
      ],
    ];
    for (const [where, go, back] of elsewhere) {
      at.press("Decide the first one");
      ask(3);
      at.get("ColumnQuestion").onReject();
      assert.equal(line(), "Proposal for Unit cost rejected.");
      go();
      assert.equal(line(), "", where);
      back();
      assert.equal(line(), "", `back from ${where}`);
    }

    // The next answer has its own line and its own way back.
    at.press("Decide the first one");
    ask(3, "two.csv");
    at.get("ColumnQuestion").onConfirm([{ kind: "part", field: "unit_cost" }]);
    assert.equal(line(), "Unit cost is Unit cost.");
    at.get("LastAnswer").onUndo();
    assert.equal(at.heard(), "Undone.");
    assert.equal(at.get("LastAnswer").last, null);
    assert.equal(at.get("ColumnQuestion").index, 3);
    assert.equal(at.get("ColumnQuestion").draft.source.name, "two.csv");
    file("one.csv");
    assert.equal(line(), "");

    // Going about takes back no answer.
    at.press("Decide the first one");
    ask(3);
    assert.equal(at.get("ColumnQuestion").ask.state, "rejected");
    const [one] = at.get("ColumnQuestion").draft.matches;
    assert.equal(one.columns[2], "quantity");
  });

  it("opens a column's question at its top where it replaces the page", async () => {
    const at = openWith();
    await settle();
    at.get("HoldsQuestion").onRead(["asset"]);
    at.identify();
    const { ColumnQuestion } = await import(
      "../src/import/ProposalQuestion.tsx"
    );
    const props = at.get("ColumnQuestion");
    for (const narrow of [{ scrollTop: 305 }, null]) {
      const focused: unknown[] = [];
      mount(ColumnQuestion as Drawn["type"], props, (element) => ({
        closest: () => narrow,
        focus: (how: unknown) =>
          focused.push([element.type, how, narrow?.scrollTop]),
      })).tree();
      assert.deepEqual(focused, [
        ["h2", { preventScroll: true }, narrow ? 0 : undefined],
      ]);
    }
  });

  it("lets a late answer change nothing the person decided", async () => {
    let answer = (_: Response) => {};
    const at = openWith({
      reply: () =>
        new Promise((done) => {
          answer = done;
        }),
    });
    await settle();
    at.kind("location");
    at.identify();
    const before = JSON.stringify(at.get("RecordGrid").columns.length);
    answer(
      Response.json(
        answerTo(at.sent[0]?.body as ImportProposalsRequest, [PUMPS()], NAMED),
      ),
    );
    await settle();
    assert.equal(at.state(), "answered");
    assert.equal(JSON.stringify(at.get("RecordGrid").columns.length), before);
    assert.equal(at.find("HoldsQuestion"), undefined);
    assert.equal(at.get("Tabs").selectedKey, "location");
  });

  it("records nothing about an answer that came when all was decided", async () => {
    let answer = (_: Response) => {};
    const at = openWith({
      reply: () =>
        new Promise((done) => {
          answer = done;
        }),
    });
    await settle();
    at.kind("asset");
    at.identify();
    at.head("Name", "asset.name");
    at.press("2 to decide");
    at.get("DecideList").onLeaveRest();
    answer(
      Response.json(
        answerTo(at.sent[0]?.body as ImportProposalsRequest, [PUMPS()], NAMED),
      ),
    );
    await at.importNow();
    assert.equal(at.runs.length, 1);
    assert.ok(!("proposals" in (at.runs[0] ?? {})));
  });

  it("drops a request when its files change, and asks again with a new id", async () => {
    const at = openWith({ reply: () => new Promise(() => {}) });
    await settle();
    at.press("Column names in row 1 · Change");
    at.page.tree();
    assert.equal(at.sent[0]?.signal.aborted, true);
    at.get("HeaderQuestion").onChoose(2);
    at.page.tree();
    await settle();
    assert.equal(at.sent.length, 2);
    assert.notEqual(at.sent[1]?.body.id, at.sent[0]?.body.id);
    assert.equal(at.sent[1]?.body.files[0]?.sources[0]?.header_row, 2);
    unmountAll();
    assert.equal(
      at.sent[1]?.signal.aborted,
      true,
      "closing it stops the request",
    );
  });

  it("follows the offer: the same id, a new one, or by hand", async () => {
    const refusal = (body: object, status = 409) =>
      Response.json(body, { status });
    for (const [reply, is, same] of [
      [
        (r: ImportProposalsRequest) =>
          Response.json({
            ...answerTo(r, [], {}),
            outcome: "try_again",
            why: "timed_out",
            proposals: null,
            offer: { try_again: true, by_hand: true },
          }),
        "down",
        true,
      ],
      [
        () => {
          throw new TypeError("offline");
        },
        "down",
        true,
      ],
      [
        () =>
          refusal({
            error: "id_taken",
            offer: { try_again: true, by_hand: true },
          }),
        "down",
        false,
      ],
      [
        () =>
          refusal({
            error: "matches_taken",
            offer: { try_again: false, by_hand: true },
          }),
        "saved",
        null,
      ],
      [
        (r: ImportProposalsRequest) =>
          Response.json({
            ...answerTo(r, [], {}),
            outcome: "by_hand",
            why: "ai_off",
            proposals: null,
          }),
        "off",
        null,
      ],
      [
        (r: ImportProposalsRequest) =>
          Response.json({
            ...answerTo(r, [], {}),
            outcome: "by_hand",
            why: "nothing_to_send",
            proposals: null,
          }),
        "nothing",
        null,
      ],
      // The settings changed after the page's last look at them.
      [
        (r: ImportProposalsRequest) =>
          Response.json({
            ...answerTo(r, [], {}),
            outcome: "by_hand",
            why: "changed",
            proposals: null,
          }),
        "changed",
        null,
      ],
      [
        () =>
          refusal(
            {
              error: "file",
              problem: "too_many_rows",
              offer: { try_again: false, by_hand: false },
            },
            422,
          ),
        "file",
        null,
      ],
    ] as const) {
      const at = openWith({ reply: reply as Reply });
      await settle();
      assert.equal(at.state(), is);
      const { again } = at.get("ProposalStatus").proposals;
      if (same === null) {
        assert.equal(again, null);
        assert.equal(at.sent.length, 1);
        continue;
      }
      again();
      at.page.tree();
      await settle();
      assert.equal(at.sent.length, 2);
      assert.equal(at.sent[1]?.body.id === at.sent[0]?.body.id, same);
    }
  });

  it("leaves the page when the person may not import any more", async () => {
    for (const body of [
      { error: "role_refused", offer: { try_again: false, by_hand: false } },
      { error: "not_found" },
    ]) {
      const at = openWith({
        reply: () => Response.json(body, { status: 403 }),
      });
      await settle();
      assert.deepEqual(at.lost, [body.error]);
    }
  });

  const decided = async (at: ReturnType<typeof openWith>) => {
    await settle();
    const holds = at.get("HoldsQuestion");
    holds.onRead(["asset"]);
    at.identify();
    at.answerAll(byGroup);
  };

  it("still records after a file is left out or read as another kind", async () => {
    const extra = source("extra.csv", null, "ID,Name", "1,Hall");
    const at = openWith({
      items: [PUMPS(), extra],
      proposed: { ...NAMED, "extra.csv": { kinds: ["location"] } },
    });
    await settle();
    at.get("HoldsQuestion").onRead(["asset"]);
    at.press("Leave this sheet out");
    at.identify();
    at.answerAll(byGroup);
    await at.importNow();
    assert.equal(at.runs[0]?.proposals, at.sent[0]?.body.id);
    assert.deepEqual(at.runs[0]?.proposal_files, ["f1"]);

    const other = openWith();
    await settle();
    other.kind("asset");
    other.identify();
    other.answerAll(byGroup);
    await other.importNow();
    assert.equal(other.runs[0]?.proposals, other.sent[0]?.body.id);
  });

  it("says which of two files with the same bytes it brings in", async () => {
    const copy = source("copy.csv", null, "ID,Name,Area,Steps", "P1,Fan,Bay,x");
    const at = openWith({
      items: [PUMPS(), copy],
      proposed: { ...NAMED, "copy.csv": NAMED["pumps.csv"] },
    });
    await settle();
    at.press("Leave this sheet out");
    at.page.tree();
    at.get("HoldsQuestion").onRead(["asset"]);
    at.identify();
    at.answerAll(byGroup);
    await at.importNow();
    const [sent] = at.runs as { files: ImportProposalsRequest["files"] }[];
    assert.deepEqual(
      sent?.files.map((f) => f.file_name),
      ["copy.csv"],
    );
    assert.equal(at.sent[0]?.body.files[0]?.file, sent?.files[0]?.file);
    assert.equal(at.runs[0]?.proposals, at.sent[0]?.body.id);
    assert.deepEqual(at.runs[0]?.proposal_files, ["f2"]);
  });

  it("names the files in the order the import sends them, once for each workbook", () => {
    const book = source("b.xlsx › One", "One", "ID,Name", "1,Fan");
    const two = {
      ...source("b.xlsx › Two", "Two", "ID,Name", "2,Bed"),
      upload: book.upload,
    };
    const items = [PUMPS(), book, two];
    const drafts = items.map((i) => draftOf(i, 1));
    const asked = model.askOf(
      drafts,
      new Map([
        [items[0]?.upload as Item["upload"], [null]],
        [book.upload, ["One", "Two"]],
      ]),
      "s1",
    );
    assert.ok(asked);
    const read = parseImportProposals(answerTo(asked, items, {}));
    const [pumps, one, other] = drafts.map((d) => ({
      ...d,
      ...model.readAs(d, ["asset"]),
    })) as [Draft, Draft, Draft];
    for (const [now, ids] of [
      [
        [pumps, one, other],
        ["f1", "f2"],
      ],
      [
        [other, pumps, one],
        ["f2", "f1"],
      ],
      [[one], ["f2"]],
    ] as const)
      assert.deepEqual(model.recordOf({ asked, read }, now), {
        proposals: "s1",
        proposal_files: ids,
      });
    const moved = { ...one, ...draftOf(book, 2) };
    assert.equal(model.recordOf({ asked, read }, [moved]), null);
    const short = { ...read, files: read.files.slice(0, 1) };
    assert.equal(model.recordOf({ asked, read: short }, [one]), null);
  });

  it("still records when saved matches answer the file after all", async () => {
    const headers = ["ID", "Name", "Area", "Steps"];
    const saved = {
      id: "m1",
      name: "Pumps",
      updated_at: "",
      version: 1,
      headers,
      mappings: [
        { kind: "asset", identify: 0, columns: [null, "name", null, null] },
      ],
    };
    const at = openWith({
      sets: [saved, { ...saved, id: "m2", name: "Other" }],
    });
    await settle();
    const pick = (value: string) =>
      elements(at.page.tree())
        .find((e) => e.props["aria-label"] === "Saved matches")
        ?.props.onChange({ target: { value } });
    assert.equal(at.sent.length, 0, "it waits to hear which set");
    pick("none");
    at.page.tree();
    await settle();
    assert.equal(at.sent.length, 1);
    assert.ok(at.get("HoldsQuestion").ask);
    pick("m1");
    await at.importNow();
    assert.equal(at.sent.length, 1);
    assert.equal(at.runs[0]?.proposals, at.sent[0]?.body.id);
  });

  it("never drops the record in silence when the files stop fitting", async () => {
    let turn = 0;
    const at = openWith({
      reply: (r) =>
        ++turn === 1
          ? Response.json(answerTo(r, [PUMPS()], NAMED))
          : new Promise(() => {}),
    });
    await decided(at);
    const bar = elements(at.page.tree()).filter(
      (e) => e.type === "button" && e.props.children === "Change",
    );
    bar[0]?.props.onClick();
    at.get("HeaderQuestion").onChoose(2);
    at.page.tree();
    await settle();
    at.kind("asset");
    at.identify();
    at.head("Fan", "asset.name");
    at.press("2 to decide");
    at.get("DecideList").onLeaveRest();
    at.page.tree();
    await settle();
    at.press("Import 2 assets");
    const dialog = at.get("Modal");
    const inside = elements([dialog.body, dialog.actions]);
    assert.ok(
      inside.some(
        (e) => typeof e.type === "function" && e.type.name === "Unrecorded",
      ),
    );
    assert.ok(
      inside.some((e) => e.props.label === "Import without that record"),
    );
    await dialog.onSubmit({ preventDefault: () => {} });
    assert.ok(!("proposals" in (at.runs[0] ?? {})));
  });

  it("offers a new request when the import refuses the set, and keeps every choice", async () => {
    let turn = 0;
    const at = openWith({
      run: () =>
        ++turn === 1
          ? Response.json({ error: "proposals_mismatch" }, { status: 409 })
          : Response.json({ error: "nothing_new" }, { status: 409 }),
    });
    await decided(at);
    await at.importNow();
    assert.equal(at.state(), "misfit");
    assert.equal(at.sent.length, 1);
    at.get("ProposalStatus").proposals.again();
    at.page.tree();
    await settle();
    assert.equal(at.sent.length, 2);
    await at.importNow();
    const [first, second] = at.runs;
    assert.notEqual(second?.proposals, first?.proposals);
    assert.equal(second?.proposals, at.sent[1]?.body.id);
    assert.deepEqual(second?.files, first?.files);
  });

  it("sends a lost import again just as it was", async () => {
    let turn = 0;
    const at = openWith({
      run: () => {
        if (++turn === 1) throw new TypeError("lost");
        return Response.json({ error: "nothing_new" }, { status: 409 });
      },
    });
    await decided(at);
    await at.importNow();
    await at.get("Modal").onSubmit({ preventDefault: () => {} });
    assert.equal(at.runs.length, 2);
    assert.deepEqual(at.runs[1], at.runs[0]);
  });

  const TWO = view({
    status: { kind: "ready", provider: { id: "q", label: "Other" } },
    import_disclosure: "other",
  });
  const lostReply = () => {
    throw new TypeError("lost");
  };
  const byHand = (r: ImportProposalsRequest, why: string) =>
    Response.json({
      ...answerTo(r, [], {}),
      outcome: "by_hand",
      why,
      proposals: null,
    });
  const NOT_SENT = "Nothing was sent";
  const NO_ANSWER = "No proposals came back";
  const CHANGED =
    "AI settings changed after you chose these files. Match them by hand, or choose them again to see what would be sent.";
  /** The title and words the screen shows for the last request. */
  const note = (at: ReturnType<typeof openWith>) => {
    const { proposals } = at.get("ProposalStatus");
    const drawn = mount(ProposalStatus as Drawn["type"], { proposals }).tree();
    const found = elements(drawn).find((e) => e.props.title);
    return [found?.props.title, textOf(found?.props.children)];
  };
  const tryAgain = async (at: ReturnType<typeof openWith>) => {
    at.get("ProposalStatus").proposals.again();
    at.page.tree();
    await settle();
  };

  it("gets the answer Hum stored when its reply was lost and the provider switched since", async () => {
    let now = view();
    let turn = 0;
    const at = openWith({
      settings: () => now,
      reply: (r) =>
        ++turn === 1
          ? lostReply()
          : Response.json(answerTo(r, [PUMPS()], NAMED)),
    });
    await settle();
    assert.equal(at.state(), "down");
    now = TWO;
    await tryAgain(at);
    assert.equal(at.state(), "answered");
    assert.deepEqual(at.sent[1]?.body, at.sent[0]?.body);
    const { provider } = at.get("ProposalStatus").proposals;
    assert.equal(provider, "Plant model", "it names who answered");
    assert.ok(at.get("HoldsQuestion").ask);
  });

  it("says a lost answer's proposals came only once they show, and until the next action", async () => {
    let turn = 0;
    const at = openWith({
      reply: (r) =>
        ++turn === 1
          ? lostReply()
          : Response.json(answerTo(r, [PUMPS()], NAMED)),
    });
    await settle();
    assert.equal(at.state(), "down");
    assert.equal(at.heard() ?? "", "");
    await tryAgain(at);
    assert.equal(at.heard(), proposalCopy.arrived(0));
    at.get("HoldsQuestion").onRead(["asset"]);
    assert.match(at.heard() ?? "", /is read as Assets\.$/);
    at.page.update({ ...at.props, online: false });
    assert.equal(at.heard(), "");
    at.page.update({ ...at.props, online: true });
    await settle();
    assert.equal(at.heard(), "", "it isn't said again");
    assert.equal(at.sent.length, 2, "nor asked again");
  });

  it("never says nothing was sent once a request may have gone", async () => {
    const retry = async (
      now: AiSettingsView,
      reply: (r: ImportProposalsRequest) => Response,
    ) => {
      let settings = view();
      let turn = 0;
      const at = openWith({
        settings: () => settings,
        reply: (r) => (++turn === 1 ? lostReply() : reply(r)),
      });
      await settle();
      settings = now;
      await tryAgain(at);
      for (const { body } of at.sent)
        assert.deepEqual(body, at.sent[0]?.body, "no other id or destination");
      return at;
    };
    const taken = (error: string, try_again: boolean) => () =>
      Response.json(
        { error, offer: { try_again, by_hand: true } },
        { status: 409 },
      );
    const changed = (r: ImportProposalsRequest) => byHand(r, "changed");
    const OTHER_DOWN = view({
      status: {
        kind: "unavailable",
        reason: "unreachable",
        provider: { id: "q", label: "Other" },
      },
      import_disclosure: "other",
    });
    for (const [now, reply] of [
      [TWO, changed],
      [OTHER_DOWN, changed],
      // The settings changed after the page's last look at them.
      [view(), changed],
      [TWO, taken("id_taken", true)],
    ] as const) {
      const at = await retry(now, reply);
      assert.equal(at.sent.length, 2);
      assert.deepEqual(note(at), [NO_ANSWER, CHANGED]);
      assert.equal(at.get("ProposalStatus").proposals.again, null);
      at.kind("asset");
      assert.ok(at.find("RecordGrid"), "the rest goes by hand");
    }
    const saved = await retry(view(), taken("matches_taken", false));
    assert.equal(note(saved)[0], NO_ANSWER);
    const off = await retry(OFF, changed);
    assert.deepEqual([off.state(), off.sent.length], ["off", 1]);
  });

  it("says nothing was sent when the request was stopped before it went", async () => {
    const at = openWith({ settings: () => TWO });
    await settle();
    assert.deepEqual(at.sent, []);
    assert.deepEqual(note(at), [NOT_SENT, CHANGED]);
    const late = openWith({ reply: (r) => byHand(r, "changed") });
    await settle();
    assert.deepEqual(note(late), [NOT_SENT, CHANGED]);
  });

  it("doesn't ask again by itself when the connection drops and returns", async () => {
    const at = openWith({ reply: () => new Promise(() => {}) });
    await settle();
    for (const online of [false, true]) {
      at.page.update({ ...at.props, online });
      at.page.tree();
      await settle();
    }
    assert.equal(at.sent.length, 1);
    assert.equal(at.state(), "down");
    await tryAgain(at);
    assert.equal(at.sent.length, 2);
    assert.deepEqual(at.sent[1]?.body, at.sent[0]?.body);
  });

  /**
   * Waits for what became of the request. Where a tab can keep an id, the page
   * hashes the files on another thread first, so no fixed wait is long enough.
   */
  const requestEnded = async (at: ReturnType<typeof openWith>) => {
    for (let tries = 0; at.state() === "waiting"; tries++) {
      assert.ok(tries < 1000, "the request never came to anything");
      await settle();
    }
  };

  it("checks the request this tab remembers after a reload", async () => {
    const kept = new Map<string, string>();
    Object.assign(globalThis, {
      window: Object.assign(new EventTarget(), {
        sessionStorage: {
          getItem: (key: string) => kept.get(key) ?? null,
          setItem: (key: string, value: string) => void kept.set(key, value),
        },
      }),
    });
    try {
      const before = openWith({ reply: lostReply });
      await requestEnded(before);
      const reloaded = openWith({
        settings: () => TWO,
        reply: (r) => byHand(r, "changed"),
      });
      await requestEnded(reloaded);
      assert.equal(reloaded.sent[0]?.body.id, before.sent[0]?.body.id);
      assert.deepEqual(note(reloaded), [NO_ANSWER, CHANGED]);
    } finally {
      unmountAll();
      Reflect.deleteProperty(globalThis, "window");
    }
  });
});
