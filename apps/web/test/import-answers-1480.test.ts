import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportMapping,
  type ImportOutcome,
  type ImportPreview,
  type ImportSet,
  type ImportTable,
  importTable,
  type SavedMatches,
  type SaveMatches,
} from "@hum/session";
import {
  applySet,
  chooseColumn,
  type Draft,
  draftOf,
  type Matching,
  mappingOf,
  placeFaults,
  questionStart,
  requestOf,
  saveOffers,
} from "../src/import-model.ts";
import { noSupply } from "../src/import-supply.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { OpenImport } = await import("../src/import/OpenImport.tsx");
const { ImportPage } = await import("../src/import/ImportPage.tsx");
const { SavedList } = await import("../src/import/SavedList.tsx");
const { ValueQuestion } = await import("../src/import/ValueQuestion.tsx");

// What an Admin decided stays until something it rests on changes (#1480).

const item = (name: string, text: string) => ({
  source: {
    name,
    sheet: null,
    rows: text
      .split("\n")
      .map((line, i) => ({ row: i + 1, cells: line.split(",") })),
  },
  upload: { file_name: name, file: "" },
});
const ROOMS = item("rooms.csv", "ID,Name,Parent\nL1,Hall,\nL2,Bay,Hall");
const FANS = item("fans.csv", "ID,Name,Make\nA1,Fan,Vex\nA2,Pump,Orr");

const setOf = (
  id: string,
  from: ReturnType<typeof item>,
  mapping: ImportMapping,
): SavedMatches => ({
  id,
  name: `Set ${id}`,
  updated_at: "",
  version: 1,
  headers: from.source.rows[0]?.cells ?? [],
  mappings: [mapping],
});
const roomRules = [{ column: 2, matches: [{ from: "Hall", to: "Hall" }] }];
const rooms = setOf("rooms", ROOMS, {
  kind: "location",
  identify: 0,
  columns: [null, "name", "parent"],
  rules: roomRules,
});
const fans = setOf("fans", FANS, {
  kind: "asset",
  identify: 0,
  columns: [null, "name", "make"],
});
const HUM = { id: "3b241101-e2bb-4255-8caf-4136c566a962" };

/** A stand-in for the server: an asset is an error until it is placed. */
function check(sent: ImportSet): ImportPreview {
  const outcomes = sent.files.flatMap((file) =>
    file.sources.flatMap((s): ImportOutcome[] => {
      const from = file.file_name === "rooms.csv" ? ROOMS : FANS;
      const table = importTable(from.source.rows, 1);
      assert.ok(!("problem" in table));
      return table.rows.map(({ row, cells }) => {
        const kind = s.mappings[0]?.kind ?? "asset";
        const placed = s.placements?.some((p) => p.row === row);
        return {
          kind,
          rows: [row],
          origins: [{ source: file.file_name, row }],
          name: cells[1] ?? "",
          source_id: cells[0] ?? "",
          result: kind === "asset" && !placed ? "error" : "new",
          reason:
            kind === "asset" && !placed ? { code: "location_missing" } : null,
          parent: null,
          location: null,
        };
      });
    }),
  );
  return { missing: [], outcomes, counts: countImport(outcomes), digest: "d" };
}

describe("answers an Admin gave by hand", () => {
  afterEach(unmountAll);

  const asset = (columns: Matching["columns"]): Matching => ({
    kind: "asset",
    identify: 0,
    columns,
    rules: [{ column: 2, matches: [{ from: "Vex", to: "Vexel" }] }],
  });

  it("come back when a column gets its field back", () => {
    const made = asset(["left_out", "name", "make"]);
    const away = chooseColumn(made, 2, "model");
    assert.equal(mappingOf(away)?.rules, undefined, "they were for the make");
    const again = chooseColumn(chooseColumn(away, 2, "left_out"), 2, "make");
    assert.deepEqual(mappingOf(again), mappingOf(made));
  });

  it("are kept for each field, and the newest one counts", () => {
    const made = asset(["left_out", "name", "make"]);
    const rule = { column: 2, matches: [{ from: "Vex", to: "V-9" }] };
    const model = {
      ...chooseColumn(made, 2, "model"),
      rules: [rule],
    };
    const make = chooseColumn(model, 2, "make");
    assert.deepEqual(make.rules, made.rules);
    assert.deepEqual(chooseColumn(make, 2, "model").rules, [rule]);
    const cleared = chooseColumn({ ...make, rules: [rule] }, 2, "model");
    assert.deepEqual(chooseColumn(cleared, 2, "make").rules, [rule]);
  });

  const table = importTable(FANS.source.rows, 1) as ImportTable;
  const byHand = (draft: Draft): Draft => ({
    ...draft,
    matches: [asset(["left_out", "name", "make"])],
    placements: [{ row: 2, target: HUM }],
  });

  it("come back when the Admin returns to a saved set or None", () => {
    const other = { ...fans, id: "other" };
    const none = byHand({ ...draftOf(FANS), table });
    const used = applySet(none, fans);
    assert.deepEqual(used.matches.map(mappingOf), fans.mappings);
    assert.deepEqual(applySet(used, null).matches, none.matches);
    const changed = byHand(used);
    const back = applySet(applySet(changed, other), fans);
    assert.deepEqual(back.matches, changed.matches);
    assert.deepEqual(back.placements, changed.placements);
    assert.deepEqual(
      saveOffers([back]).map((o) => o.saved?.id),
      ["fans"],
    );
  });

  it("don't cover a newer version of the set", () => {
    const used = byHand(applySet(draftOf(FANS), fans));
    const newer = { ...fans, version: 2 };
    const back = applySet(applySet(used, null), newer);
    assert.deepEqual(back.matches.map(mappingOf), fans.mappings);
  });

  it("don't follow a file to another row of column names", () => {
    const used = applySet(byHand(draftOf(FANS)), fans);
    assert.deepEqual(
      applySet({ ...used, ...draftOf(FANS, 1) }, null).matches,
      [],
    );
  });

  it("focus the active file button when a saved set replaces the Assets tab", () => {
    const focused: string[] = [];
    const page = mount(
      OpenImport as Drawn["type"],
      {
        siteId: "site",
        siteName: "Plant",
        supplied: noSupply,
        sets: [rooms, fans, { ...fans, id: "other" }],
        open: { items: [ROOMS, FANS], issues: [] },
        online: false,
        narrow: true,
        heading: { current: null },
      },
      (e) => {
        if (e.props["aria-label"] === "Saved matches")
          return { getClientRects: () => [] };
        if (e.props.className === "import-whole")
          return {
            querySelector: (selector: string) => {
              assert.equal(selector, "button[data-active-source]");
              return { focus: () => focused.push("button") };
            },
          };
        return e.type === "h1"
          ? { focus: () => focused.push("heading") }
          : null;
      },
    );
    const choose = (label: string, value: string) =>
      elements(page.tree())
        .find((e) => e.props["aria-label"] === label)
        ?.props.onChange({ target: { value } });
    choose("Saved matches", fans.id);
    choose("Show", "asset");
    page.tree();
    focused.length = 0;
    choose("Saved matches", "other");
    const { groups } = one(page.tree(), "ImportCountsTable").props;
    const active = groups.flatMap(({ file }: { file: Drawn[] }) =>
      elements(file).filter(
        (e) => e.type === "button" && e.props["data-active-source"],
      ),
    );
    assert.deepEqual(
      active.map((e: Drawn) => e.props.children),
      ["fans.csv"],
    );
    assert.deepEqual(focused, ["button"]);
  });

  it("keep every file's placements when a value is confirmed again", async () => {
    const asked: ImportSet[] = [];
    const page = mount(OpenImport as Drawn["type"], {
      siteId: "site",
      siteName: "Plant",
      supplied: noSupply,
      sets: [rooms, fans],
      open: { items: [ROOMS, FANS], issues: [] },
      api: {
        preview: async (_: string, sent: ImportSet) => {
          asked.push(sent);
          return { ok: true, value: check(sent) };
        },
      },
      online: true,
      narrow: true,
      heading: { current: null },
    });
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        page.tree();
        await new Promise((done) => setTimeout(done));
      }
    };
    const sent = () =>
      asked.at(-1)?.files.flatMap((f) => f.sources[0]?.placements ?? []);
    await settle();
    button(page.tree(), "Place assets").props.onClick();
    const placed = [2, 3].map((row) => ({ row, target: HUM }));
    one(page.tree(), "PlaceQuestion").props.onConfirm(
      placed.map(({ row, target }) => ({
        origin: { source: "fans.csv", row },
        target,
      })),
    );
    await settle();
    assert.deepEqual(sent(), placed);
    elements(page.tree())
      .find((e) => e.props["aria-label"] === "Show")
      ?.props.onChange({ target: { value: "location" } });
    const values = (to: string) => {
      elements(page.tree())
        .findLast((e) => e.props.className?.includes("import-value-button"))
        ?.props.onClick();
      one(page.tree(), "ValueQuestion").props.onConfirm({
        column: 2,
        matches: [{ from: "Hall", to }],
      });
    };
    values("Hall");
    await settle();
    assert.deepEqual(sent(), placed, "the same answer");
    values("Bay");
    await settle();
    assert.deepEqual(sent(), placed, "another answer");
  });

  it("send no placement in a location that can't come in or was left out", () => {
    const target = { source: "rooms.csv", row: 2 };
    const drafts = [
      draftOf(ROOMS, 1, [rooms]),
      { ...draftOf(FANS, 1, [fans]), placements: [{ row: 2, target }] },
    ];
    const sent = (faults?: ReturnType<typeof placeFaults>) =>
      requestOf(drafts, faults)?.files.flatMap(
        (f) => f.sources[0]?.placements ?? [],
      );
    assert.deepEqual(sent(), [{ row: 2, target }]);
    const answer = requestOf(drafts);
    assert.ok(answer);
    for (const result of ["error", "left_out"] as const) {
      const preview = check(answer);
      const [first] = preview.outcomes;
      assert.ok(first);
      first.result = result;
      assert.deepEqual(sent(placeFaults(preview)), []);
    }
  });
});

describe("saved matches management", () => {
  afterEach(unmountAll);
  for (const action of ["Rename", "Delete"]) {
    it(`pins ${action} at open and requires a fresh choice on a newer set`, async () => {
      let focused = 0;
      const sent: unknown[] = [];
      const props = {
        when: () => "today",
        online: true,
        edit: async (change: unknown) => {
          sent.push(change);
          return "matches_changed";
        },
      };
      const list = mount(
        SavedList as Drawn["type"],
        { ...props, sets: [rooms] },
        (e) => (e.type === "h2" ? { focus: () => focused++ } : null),
      );
      Object.assign(document, { getElementById: () => null });
      button(list.tree(), action).props.onClick();
      const name = action === "Rename" ? "Mine" : null;
      if (name)
        one(list.tree(), "input").props.onChange({ target: { value: name } });
      list.update({
        ...props,
        sets: [{ ...rooms, version: 2, name: "Theirs" }],
      });
      const submit = () =>
        one(list.tree(), "form").props.onSubmit({
          preventDefault: () => undefined,
        });
      await submit();
      assert.deepEqual(sent, [{ id: rooms.id, version: 1, name }]);
      assert.equal(
        elements(list.tree()).some((e) => e.type === "form"),
        false,
      );
      assert.equal(one(list.tree(), "strong").props.children, "Theirs");
      assert.equal(focused, 1);
      button(list.tree(), action).props.onClick();
      if (name) assert.equal(one(list.tree(), "input").props.value, name);
      await submit();
      assert.deepEqual(sent[1], { id: rooms.id, version: 2, name });
    });
  }
});

describe("saved matches someone else deleted", () => {
  afterEach(unmountAll);

  it("leave the page as it is, with focus on their heading", async () => {
    let focused = 0;
    const props = { when: () => "today", online: true };
    const list = mount(
      SavedList as Drawn["type"],
      { ...props, sets: [rooms], edit: async () => "matches_changed" },
      (e) => (e.type === "h2" ? { focus: () => focused++ } : null),
    );
    // The button that opened the form is gone with its set.
    Object.assign(document, { getElementById: () => null });
    button(list.tree(), "Rename").props.onClick();
    const done = one(list.tree(), "form").props.onSubmit({
      preventDefault: () => undefined,
    });
    await done;
    list.update({ ...props, sets: [], edit: async () => null });
    const alert = elements(list.tree()).find((e) => e.props.role === "alert");
    assert.match(String(alert?.props.children), /couldn’t confirm that change/);
    assert.equal(focused, 1);
  });
});

describe("deleting the last saved matches", () => {
  afterEach(unmountAll);

  it("keeps a newer set and moves focus to the page heading only when already gone", async () => {
    const newer = { ...rooms, version: 2, name: "Theirs" };
    let left = [rooms];
    let focused = 0;
    const page = mount(ImportPage as Drawn["type"], {
      session: {
        currentSiteCode: "P1",
        rolesAt: { P1: ["Admin"] },
        sites: [{ id: "site", name: "Plant", code: "P1" }],
      },
      organisation: "Company",
      api: {
        list: async () => ({ ok: true, value: [] }),
        matches: async (_: string, edit?: object) => {
          if (!edit) return { ok: true, value: left };
          if (left[0] === rooms) {
            assert.deepEqual(edit, {
              id: rooms.id,
              version: rooms.version,
              name: null,
            });
            left = [newer];
            return {
              ok: false,
              error: { error: "matches_changed", id: rooms.id, set: newer },
            };
          }
          left = [];
          return {
            ok: false,
            error: { error: "matches_changed", id: rooms.id, set: null },
          };
        },
      },
      online: true,
      layout: "wide",
      narrow: false,
      notify: () => undefined,
      nav: {},
      onDirty: () => undefined,
      onImported: () => undefined,
      onSignedOut: () => undefined,
      onRefused: () => undefined,
    });
    page.tree();
    await new Promise((done) => setTimeout(done));
    one(page.tree(), "ImportStart").props.heading.current = {
      focus: () => focused++,
    };
    const list = () => one(page.tree(), "SavedList").props;
    const remove = (version: number) =>
      list().edit({ id: rooms.id, version, name: null });
    assert.equal(await remove(rooms.version), "matches_changed");
    assert.equal(focused, 0);
    assert.deepEqual(list().sets, [newer]);
    assert.equal(await remove(newer.version), null);
    assert.equal(focused, 1);
  });
});

describe("the question about a column's values", () => {
  afterEach(unmountAll);

  it("can't be confirmed without a connection", () => {
    const confirmed: unknown[] = [];
    const page = mount(ValueQuestion as Drawn["type"], {
      table: importTable(FANS.source.rows, 1),
      matching: {
        kind: "asset",
        identify: 0,
        columns: ["left_out", "name", "make"],
        rules: [
          {
            column: 2,
            matches: ["Vex", "Orr"].map((from) => ({ from, to: from })),
          },
        ],
      },
      column: 2,
      online: false,
      onClose: () => undefined,
      onConfirm: (rule: unknown) => confirmed.push(rule),
    });
    const submit = elements(page.tree()).find((e) => e.props.type === "submit");
    assert.equal(submit?.props.disabled, true);
    one(page.tree(), "form").props.onSubmit({
      preventDefault: () => undefined,
    });
    assert.deepEqual(confirmed, []);
  });

  it("keeps its column in sight when the window narrows", async () => {
    const view = { left: 0, right: 1200 };
    const span = (left: () => number, right: () => number) => ({
      getBoundingClientRect: () => ({ left: left(), right: right() }),
    });
    const scroller = {
      ...span(
        () => 0,
        () => view.right,
      ),
      clientLeft: 0,
      get clientWidth() {
        return view.right;
      },
      scrollLeft: 0,
      querySelector: () => head,
      querySelectorAll: () => [column],
    };
    const at = (x: number) => () => x - scroller.scrollLeft;
    const column = { ...span(at(1000), at(1200)), cellIndex: 0 };
    const head = {
      ...span(at(1010), at(1190)),
      closest: (tag: string) => (tag === "th" ? column : null),
    };
    const question = {
      offsetWidth: 424,
      classList: { toggle: () => undefined },
      style: { insetInlineStart: "" },
    };
    const sheet = {
      ...scroller,
      querySelector: (of: string) =>
        of === ".import-question" ? question : scroller,
    };
    let resize = () => {};
    const stand = {
      getComputedStyle: () => ({ zIndex: "1" }),
      ResizeObserver: class {
        constructor(run: () => void) {
          resize = run;
        }
        observe() {}
        disconnect() {}
      },
    };
    Object.assign(globalThis, stand);
    try {
      const page = mount(
        OpenImport as Drawn["type"],
        {
          siteId: "site",
          siteName: "Plant",
          supplied: noSupply,
          sets: [fans],
          open: { items: [FANS], issues: [] },
          api: { preview: () => new Promise(() => {}) },
          online: true,
          narrow: false,
          heading: { current: null },
        },
        (e) => (e.props.className === "import-sheet" ? sheet : null),
      );
      elements(page.tree())
        .findLast((e) => e.props.className?.includes("import-value-button"))
        ?.props.onClick();
      page.tree();
      assert.equal(question.style.insetInlineStart, "568px");
      view.right = 700;
      resize();
      assert.equal(column.getBoundingClientRect().right, 700);
      assert.equal(question.style.insetInlineStart, "68px");
    } finally {
      for (const name of Object.keys(stand))
        Reflect.deleteProperty(globalThis, name);
    }
  });

  it("opens beside its column, or else at the lower right", () => {
    const at = (left: number, right: number, width: number) =>
      questionStart({ left, right }, { left: 0, right: width }, 424);
    assert.equal(at(100, 300, 1200), 308);
    assert.equal(at(800, 1000, 1200), 368);
    assert.equal(at(300, 500, 768), null);
  });
});

describe("two files recovering from a concurrent saved match update", () => {
  afterEach(unmountAll);

  async function conflict(same: boolean) {
    const sibling = item(
      "bays.csv",
      "ID,Name,Parent\nL3,Zone,Hall\nL4,Gate,Hall",
    );
    const newer = setOf(rooms.id, ROOMS, {
      kind: "location",
      identify: 0,
      columns: [null, "name", "parent"],
      rules: [{ column: 2, matches: [{ from: "Hall", to: "Yard" }] }],
    });
    newer.version = 2;
    const runs: (ImportSet & { save: SaveMatches[] })[] = [];
    const page = mount(OpenImport as Drawn["type"], {
      siteId: "site",
      siteName: "Plant",
      supplied: noSupply,
      sets: [rooms],
      open: { items: [ROOMS, sibling], issues: [] },
      api: {
        preview: async (_: string, sent: ImportSet) => ({
          ok: true,
          value: check(sent),
        }),
        run: async (_: string, sent: (typeof runs)[number]) => {
          runs.push(sent);
          return {
            ok: false,
            error: {
              error: "matches_changed",
              id: rooms.id,
              set: { ...newer, version: runs.length + 1 },
            },
          };
        },
      },
      onSetChanged: () => {},
      online: true,
      narrow: true,
      heading: { current: null },
    });
    const select = (label: string, value: string) =>
      elements(page.tree())
        .find((e) => e.props["aria-label"] === label)
        ?.props.onChange({ target: { value } });
    const edit = (file: string, to: string) => {
      select("File or sheet", file);
      elements(page.tree())
        .findLast((e) => e.props.className?.includes("import-value-button"))
        ?.props.onClick();
      one(page.tree(), "ValueQuestion").props.onConfirm({
        column: 2,
        matches: [{ from: "Hall", to }],
      });
    };
    select("Show", "location");
    if (same) edit("rooms.csv", "Yard");
    edit("bays.csv", "Dock");
    page.tree();
    await new Promise((done) => setTimeout(done));
    button(page.tree(), "Import 4 locations").props.onClick();
    const submit = () =>
      one(page.tree(), "Modal").props.onSubmit({ preventDefault() {} });
    await submit();
    assert.deepEqual(
      runs[0]?.save.filter((s) => s.update),
      [
        {
          sources: [same ? "rooms.csv" : "bays.csv"],
          name: rooms.name,
          update: { id: rooms.id, version: 1 },
        },
      ],
    );
    const dialog = () => one(page.tree(), "SaveSets").props;
    return { dialog, submit, runs, page };
  }

  it("keeps the unchanged first file from silently updating v2 ahead of the edited file", async () => {
    const { dialog, submit, runs } = await conflict(false);
    assert.deepEqual(dialog().saves, [
      { sources: ["rooms.csv"], name: "rooms.csv" },
      { sources: ["bays.csv"], name: "bays.csv" },
    ]);
    const edited = dialog().offers[1];
    assert.equal(edited.saved.version, 2);
    assert.match(dialog().changed(edited), /changed while/);
    dialog().onName(edited, { update: true });
    assert.equal(dialog().offers[0].saved, null);
    await submit();
    assert.deepEqual(runs[1]?.save, [
      { sources: ["rooms.csv"], name: "rooms.csv" },
      {
        sources: ["bays.csv"],
        name: rooms.name,
        update: { id: rooms.id, version: 2 },
      },
    ]);
    assert.deepEqual(runs[1]?.files, runs[0]?.files);
    assert.equal(dialog().offers[1].saved.version, 3);
    assert.deepEqual(
      dialog().saves.map((s: SaveMatches) => s.update),
      [undefined, undefined],
    );
  });

  it("keeps the disagreeing sibling from updating v2 when the selected file already matches", async () => {
    const { dialog, page } = await conflict(true);
    assert.deepEqual(dialog().saves, [
      { sources: ["bays.csv"], name: "bays.csv" },
    ]);
    const sibling = dialog().offers[0];
    assert.match(dialog().changed(sibling), /changed while/);
    dialog().onName(sibling, { update: true });
    assert.deepEqual(dialog().saves[0].update, { id: rooms.id, version: 2 });
    one(page.tree(), "Modal").props.onClose();
    button(page.tree(), "Import 4 locations").props.onClick();
    assert.equal(dialog().saves[0].update, undefined);
    assert.equal(dialog().changed(dialog().offers[0]), undefined);
  });
});
