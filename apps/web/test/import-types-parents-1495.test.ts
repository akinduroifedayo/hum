import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  type AiSettingsView,
  type ImportMapping,
  type ImportPreview,
  type ImportProposalsRequest,
  parseImportProposals,
} from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createImportApi } from "../src/import-api.ts";
import { reviewOf } from "../src/import-ask-model.ts";
import * as assets from "../src/import-assets-model.ts";
import { importReason } from "../src/import-copy.ts";
import {
  type Draft,
  draftOf,
  type Matching,
  mappingOf,
  reuseMapping,
  sameMapping,
  sourceQuestions,
} from "../src/import-model.ts";
import * as model from "../src/import-proposals-model.ts";
import { noSupply } from "../src/import-supply.ts";
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";

const { saidFor } = await import("../src/import/ImportAskPanel.tsx");
const { OpenImport } = await import("../src/import/OpenImport.tsx");
const questions = await import("../src/import/AssetQuestions.tsx");
const { ValueQuestion } = await import("../src/import/ValueQuestion.tsx");

const PUMP = "00000000-0000-4000-8000-000000000002";
const MOTOR = "00000000-0000-4000-8000-000000000001";
const settle = () => new Promise((done) => setTimeout(done, 5));
const why = "Its words fit.";

const file = (name: string, ...rows: string[]) => ({
  source: {
    name,
    sheet: null,
    rows: rows.map((cells, i) => ({ row: i + 1, cells: cells.split(",") })),
  },
  upload: { file_name: name, file: "QQ==" },
});
const REGISTER = () =>
  file(
    "assets.csv",
    "ID,Name",
    "PMP-204,Coolant pump",
    "PMP-204-MTR,Drive motor",
    "PMP-205,Pump motor",
    "FAN-1,Belt fan",
  );
type Item = ReturnType<typeof file>;

/** The server's answer about one file. */
const answer = (
  { id, files }: Pick<ImportProposalsRequest, "id" | "files">,
  item: Item,
  sheet: {
    kinds?: string[];
    parents?: number;
    values?: object[][];
    held?: number;
    procedure?: number;
  } = {},
  types: [string, string, string][] = [],
) => ({
  id,
  outcome: "proposals",
  why: null,
  proposals: id,
  offer: { try_again: false, by_hand: true },
  files: files.map(() => ({
    id: "f1",
    system: null,
    sheets: [
      {
        id: "f1s1",
        sheet: null,
        header_row: 1,
        state: "asked",
        problem: null,
        confirmed: [],
        mapped: null,
        kinds: sheet.kinds
          ? { group: "needs_a_look", values: sheet.kinds, reason: why }
          : { group: "cant_place" },
        split: null,
        parents:
          sheet.parents === undefined
            ? null
            : { group: "needs_a_look", column: sheet.parents, reason: why },
        columns: item.source.rows[0]?.cells.map((heading, index) => ({
          index,
          id: `f1s1c${index + 1}`,
          heading,
          proposal: { group: "cant_place" },
          values: sheet.values?.[index] ?? [],
          manual: sheet.procedure === index ? "procedure" : null,
          ...(sheet.held === index && { held: true }),
        })),
      },
    ],
  })),
  types: types.map(([contains, typeId, name]) => ({
    group: "needs_a_look",
    contains,
    type: { id: typeId, name },
    reason: why,
    sheets: ["f1s1"],
  })),
});
const RULES: [string, string, string][] = [
  ["pump", PUMP, "Pump"],
  ["motor", MOTOR, "Motor"],
  ["boiler", "00000000-0000-4000-8000-000000000010", "Boiler"],
];

const none: model.Rejected = new Set();
const decidedAs = (item: Item, matching: Matching): Draft => ({
  ...draftOf(item, 1),
  matches: [matching],
});
const ASSETS: Matching = {
  kind: "asset",
  identify: 0,
  columns: ["left_out", "name"],
};
function setFor(
  item: Item,
  draft: Draft,
  ...rest: [Parameters<typeof answer>[2]?, [string, string, string][]?]
): model.ProposalSet {
  const asked = model.askOf(
    [{ ...draft, matches: [], saved: null }],
    new Map([[item.upload, [null]]]),
    "s1",
  );
  assert.ok(asked);
  return {
    asked,
    read: parseImportProposals(answer(asked, item, ...rest)),
  };
}
/** The draft with its set, which knows it by its upload. */
const targets = (set: model.ProposalSet | null, d: Draft, no = none) =>
  model.furtherQuestions(set, d, no).map((q) => q.target);

describe("what an import still asks about its assets (#1495)", () => {
  const item = REGISTER();
  const draft = decidedAs(item, ASSETS);
  const set = setFor(item, draft, { parents: 0 }, RULES);

  it("asks about each rule a name fits, then the hierarchy, and drops one once answered or rejected", () => {
    assert.deepEqual(targets(set, draft), [
      "type:pump",
      "type:motor",
      "parents",
    ]);
    assert.deepEqual(model.openProposals(set, [draft], none), {
      sheets: 0,
      columns: 0,
      further: 3,
    });
    const ruled = {
      ...draft,
      matches: [
        assets.withRule(ASSETS, {
          contains: "coolant pump",
          type: PUMP,
          proposed: "pump",
        }),
      ],
    };
    assert.deepEqual(targets(set, ruled), ["type:motor", "parents"]);
    const no = new Set([
      model.rejectionFor(draft, { word: "motor" }),
      model.rejectionFor(draft, "parents"),
    ]);
    assert.deepEqual(targets(set, ruled, no), []);
    // Rejecting for one file or heading row says nothing of another.
    const other = { ...draft, source: { ...draft.source, name: "b.csv" } };
    assert.notEqual(
      model.rejectionFor(draft, "parents"),
      model.rejectionFor(other, "parents"),
    );
  });

  it("hides an Ask answer when a different type rule is left at the same count", () => {
    const d = decidedAs(item, { ...ASSETS, identify: undefined });
    const review = (reject: string, rules = RULES) => {
      const proposed = setFor(item, d, {}, rules);
      const rejected = new Set([model.rejectionFor(d, { word: reject })]);
      const questions = [
        ...sourceQuestions(d),
        ...model.furtherQuestions(proposed, d, rejected),
      ];
      const read = reviewOf({
        drafts: [d],
        sheets: new Map([[item.upload, [null]]]),
        questions: questions.map((q) => ({ ...q, d })),
        nameOf: ({ target }) => String(target),
        set: null,
        preview: null,
      });
      assert.ok(read);
      return read;
    };
    const pump = review("motor");
    const motor = review("pump");
    assert.deepEqual(pump.request, motor.request);
    const links = pump.request.open;
    assert.deepEqual(
      links.map((l) => l.what),
      ["identify", "types"],
    );
    const answer = {
      about: pump.key,
      read: {
        outcome: "answered" as const,
        written_by: "ai" as const,
        not_chosen: [],
        facts: [
          {
            id: "decisions.all",
            about: "decisions" as const,
            what: "all" as const,
            required: true,
            count: 2,
            needs_person: true,
            links,
          },
        ],
      },
    };
    const current = saidFor(answer, review("motor"));
    assert.equal(current.lines.at(-1)?.title, "type:pump");
    const stale = saidFor(answer, motor);
    assert.deepEqual(stale.lines, []);
    assert.ok(stale.again);
    assert.equal(
      saidFor({ ...answer, about: motor.key }, motor).lines.at(-1)?.title,
      "type:motor",
    );
    // Boiler matches no row. Its rejection leaves both questions unchanged.
    const both = review("boiler");
    assert.equal(both.key, review("fan").key);
    assert.notEqual(both.key, review("boiler", [...RULES].reverse()).key);
  });

  it("asks about a rule only for a sheet it is for", () => {
    const [pump, ...others] = set.read.types;
    assert.ok(pump);
    const types = [{ ...pump, sheets: ["f2s1"] }, ...others];
    assert.deepEqual(targets({ ...set, read: { ...set.read, types } }, draft), [
      "type:motor",
      "parents",
    ]);
  });

  it("asks nothing that uses a column holding an instruction, and leaves it to the person", () => {
    const heldIn = (held: number, d = draft) =>
      targets(setFor(item, d, { parents: 0, held }, RULES), d);
    assert.deepEqual(heldIn(1), []);
    assert.deepEqual(
      targets(setFor(item, draft, { parents: 0, procedure: 1 }, RULES), draft),
      [],
    );
    // The numbers show the hierarchy, and the names alone the types.
    assert.deepEqual(heldIn(0), ["type:pump", "type:motor"]);
    assert.deepEqual(assets.parentsByHand(draft), { column: 0 });
  });

  it("asks nothing before the names have a column, for another kind, or without a proposal", () => {
    const unnamed = decidedAs(item, { ...ASSETS, columns: ["", "left_out"] });
    assert.deepEqual(targets(set, unnamed), ["parents"]);
    const rooms = decidedAs(item, { ...ASSETS, kind: "location" });
    assert.deepEqual(targets(set, rooms), []);
    assert.deepEqual(targets(null, draft), []);
  });

  it("asks a person about an asset two rules fit, with or without AI", () => {
    const both = [
      { contains: "pump", type: PUMP },
      { contains: "motor", type: MOTOR },
    ].reduce(assets.withRule, ASSETS);
    const clash = { ...draft, matches: [both] };
    assert.deepEqual(targets(null, clash), ["type_clash"]);
    const { unclear, none: without } = assets.typesLeft(
      assets.assetsOf(clash),
      both.types,
    );
    assert.deepEqual(
      unclear.map(({ name, fits }) => [name, fits]),
      [["Pump motor", [PUMP, MOTOR]]],
    );
    assert.deepEqual(
      without.map(({ name }) => name),
      ["Belt fan"],
    );
    const settled = assets.withTypeRows(both, [{ row: 4, type: null }]);
    assert.deepEqual(targets(null, { ...draft, matches: [settled] }), []);
  });

  it("says why rules can't be used yet, and keeps one rule for each run of words", () => {
    const pump = { contains: "Pump", type: PUMP };
    assert.equal(assets.ruleProblem([{ ...pump, contains: " - " }]), "words");
    assert.equal(assets.ruleProblem([{ ...pump, type: "" }]), "type");
    assert.equal(
      assets.ruleProblem([pump, { contains: "pump ", type: MOTOR }]),
      "twice",
    );
    assert.equal(assets.ruleProblem([pump]), null);
    const once = assets.withRule(assets.withRule(ASSETS, pump), {
      contains: "pump",
      type: MOTOR,
    });
    assert.deepEqual(once.types?.rules, [{ contains: "pump", type: MOTOR }]);
  });

  it("sends the rules and the hierarchy with the mapping, and saves neither a row nor a proposal's word", () => {
    const m: Matching = {
      ...ASSETS,
      types: {
        rules: [{ contains: "pump", type: PUMP, proposed: "pump" }],
        rows: [{ row: 5, type: null }],
      },
      parents: { column: 0 },
    };
    const mapping = mappingOf(m);
    assert.deepEqual(mapping?.types, m.types);
    assert.deepEqual(mapping?.parents, { column: 0 });
    // Once another column has the numbers, this one shows no parents.
    const moved = mappingOf({ ...m, identify: null });
    assert.equal(moved && "parents" in moved, false);
    assert.equal("types" in (mappingOf(ASSETS) as ImportMapping), false);

    const plain = mapping as ImportMapping;
    assert.ok(sameMapping(plain, { ...plain }));
    assert.equal(
      sameMapping(plain, { ...plain, parents: undefined } as never),
      false,
    );
    assert.equal(
      sameMapping(plain, {
        ...plain,
        types: { rules: [{ contains: "pump", type: MOTOR }] },
      }),
      false,
    );
    assert.deepEqual(reuseMapping(plain).types, m.types);
  });

  it("finds the hierarchy by hand in the column that shows most of it", () => {
    assert.deepEqual(assets.parentsByHand(draft), { column: 0 });
    const [group, ...rest] = assets.parentGroups(draft, { column: 0 });
    assert.deepEqual(rest, []);
    assert.deepEqual(
      [group?.parent.value, group?.children.map((c) => c.value)],
      ["PMP-204", ["PMP-204-MTR"]],
    );
  });

  it("words why an asset can't take its type", () => {
    assert.equal(
      importReason({ code: "type_unclear", types: ["Pump", "Motor"] }, "asset"),
      "Its name fits Pump, Motor. Choose one type.",
    );
    assert.match(
      importReason({ code: "type_unusable", value: "Kiln" }, "asset"),
      /the type Kiln here/,
    );
    assert.match(
      importReason({ code: "type_unusable", value: "" }, "asset"),
      /isn’t in Hum any more/,
    );
  });
});

describe("what the AI says a column's words mean (#1495)", () => {
  const item = file("pms.csv", "Title,Every", "Grease,Weekly", "Check,Monthly");
  const values = [
    [],
    [
      {
        group: "needs_a_look",
        field: "pm.interval_days",
        from: ["Weekly"],
        to: "7",
        reason: why,
      },
    ],
  ];
  const as = (columns: Matching["columns"], extra: Partial<Matching> = {}) =>
    decidedAs(item, { kind: "pm", identify: null, columns, ...extra });

  it("shows only for the field the person gave, until they answer", () => {
    const plan = as(["name", "interval_days"]);
    const set = setFor(item, plan, { values });
    assert.deepEqual(model.furtherQuestions(set, plan, none), [
      { kind: "pm", target: 1, values: 1 },
    ]);
    const ask = model.valueAsk(set, plan, "pm", 1, none);
    assert.deepEqual([...(ask?.to ?? [])], [["Weekly", "7"]]);
    assert.equal(
      model.valueAsk(set, as(["name", "meter"]), "pm", 1, none),
      null,
    );
    const ruled = as(["name", "interval_days"], {
      rules: [{ column: 1, matches: [] }],
    });
    assert.equal(model.valueAsk(set, ruled, "pm", 1, none), null);
    const no = new Set([
      model.rejectionFor(plan, { values: 1, field: "pm.interval_days" }),
    ]);
    assert.equal(model.valueAsk(set, plan, "pm", 1, no), null);
  });

  it("fills in what it proposes and makes the person choose for the rest", () => {
    const plan = as(["name", "interval_days"]);
    const ask = model.valueAsk(
      setFor(item, plan, { values }),
      plan,
      "pm",
      1,
      none,
    );
    assert.ok(ask && plan.table && plan.matches[0]);
    const rules: unknown[] = [];
    const page = mount(ValueQuestion as Drawn["type"], {
      table: plan.table,
      matching: plan.matches[0],
      column: 1,
      online: true,
      proposal: {
        ask,
        position: { at: 0, total: 1 },
        onMove: () => {},
        onReject: () => {},
      },
      onClose: () => {},
      onConfirm: (rule: unknown) => rules.push(rule),
    });
    const drawn = () => elements(page.tree());
    const selects = () =>
      drawn().filter((e) => e.props["aria-label"] && e.props.onChange);
    const form = () => drawn()[0]?.props;
    assert.deepEqual(
      selects().map((e) => e.props["aria-label"]),
      ["Monthly"],
    );
    form()?.onSubmit({ preventDefault: () => {} });
    assert.deepEqual(rules, []);
    selects()[0]?.props.onChange({ target: { value: "omit" } });
    form()?.onSubmit({ preventDefault: () => {} });
    assert.deepEqual(rules, [
      {
        column: 1,
        matches: [
          { from: "Weekly", to: "7" },
          { from: "Monthly", to: null },
        ],
      },
    ]);
  });
});

describe("the open import with types and hierarchy (#1495)", () => {
  afterEach(unmountAll);
  const READY: ImportPreview = {
    outcomes: [],
    counts: {
      new: 4,
      refreshed: 0,
      no_change: 0,
      skipped: 0,
      left_out: 0,
      error: 0,
    },
    missing: [],
    digest: "d",
  };
  const view = {
    mode: "on",
    status: { kind: "ready", provider: { id: "p", label: "Plant model" } },
    features: { import_matching: true },
    import_disclosure: "shown",
  } as unknown as AiSettingsView;

  function openWith({
    asks = true,
    item = REGISTER(),
    sheet = { kinds: ["asset"], parents: 0 } as Parameters<typeof answer>[2],
  } = {}) {
    const previews: { files: { sources: { mappings: Matching[] }[] }[] }[] = [];
    const runs: typeof previews = [];
    const api = createImportApi(async (url, init) => {
      const body = JSON.parse(String(init?.body));
      if (String(url).endsWith("/proposals"))
        return Response.json(answer(body, item, sheet, RULES));
      if (String(url).endsWith("/preview")) {
        previews.push(body);
        return Response.json(READY);
      }
      runs.push(body);
      return Response.json({ error: "nothing_new" }, { status: 409 });
    });
    const page = mount(OpenImport as Drawn["type"], {
      siteId: "site",
      siteName: "Plant",
      supply: { ask: () => {} },
      supplied: noSupply,
      when: (iso: string) => iso,
      sets: [],
      open: { items: [item], issues: [] },
      api,
      assetTypes: {
        list: async () => ({
          ok: true,
          value: {
            mayEdit: false,
            types: [
              { id: PUMP, name: "Pump", archivedAt: null, fields: [] },
              { id: MOTOR, name: "Motor", archivedAt: null, fields: [] },
              { id: "old", name: "Old", archivedAt: "x", fields: [] },
              {
                id: "strict",
                name: "Strict",
                archivedAt: null,
                fields: [{ required: true }],
              },
            ],
          },
        }),
      },
      online: true,
      compact: false,
      narrow: false,
      heading: { current: null },
      onLost: () => {},
      onDone: () => {},
      gate: asks
        ? {
            disclosed: model.disclosureOf(view),
            sheets: new Map([[item.upload, [null]]]),
            ai: { settings: async () => ({ ok: true, value: view }) },
          }
        : null,
    });
    const find = (name: string) =>
      elements(page.tree()).find(
        (e) => typeof e.type === "function" && e.type.name === name,
      )?.props;
    const get = (name: string) => {
      const props = find(name);
      assert.ok(props, `${name} is drawn`);
      return props;
    };
    const has = (words: string) =>
      elements(page.tree()).find(
        (e) =>
          e.type === "button" &&
          [e.props.children].flat().join("").startsWith(words),
      );
    /** Says which column holds the numbers and which the names. */
    const map = () => {
      has("Decide the first one")?.props.onClick();
      get("IdentifyQuestion").onConfirm(0);
      for (const ask = () => find("ColumnQuestion"); ask(); )
        ask()?.onConfirm([{ kind: "asset", field: "name" }]);
    };
    page.tree();
    return { page, find, get, has, map, previews, runs };
  }
  const mappingIn = (bodies: ReturnType<typeof openWith>["previews"]) =>
    bodies.at(-1)?.files[0]?.sources[0]?.mappings[0];

  it("includes a mapped unit in navigation while other fields are undecided", async () => {
    const at = openWith({
      item: file(
        "supply.csv",
        "ID,Name,Unit,Private signal",
        "X-1,Coral bush,PCS,private rune",
        "X-2,Coral pin,oddcrate,hidden bolt",
      ),
      sheet: {
        kinds: ["part"],
        values: [
          [],
          [],
          [
            {
              group: "needs_a_look",
              field: "part.stock_unit",
              from: ["PCS"],
              to: "each",
              reason: why,
            },
          ],
        ],
      },
    });
    await settle();
    at.get("HoldsQuestion").onRead(["part"]);
    const heads = () =>
      elements(at.get("RecordGrid").columns.map((c: Drawn["props"]) => c.head));
    const select = heads().find(
      (e) => e.props["aria-label"] === "What Unit holds",
    );
    assert.ok(select);
    select.props.onChange({ target: { value: "part.stock_unit" } });
    const unit = heads().find(
      (e) =>
        e.type === "button" && e.props.children?.[0]?.props?.title === "Unit",
    );
    assert.ok(unit);
    unit.props.onClick();
    const proposal = at.get("ValueQuestion").proposal;
    assert.deepEqual(proposal.position, { at: 3, total: 4 });
    proposal.onMove(-1);
    assert.equal(at.get("ColumnQuestion").position.at, 2);
    at.get("ColumnQuestion").onMove(1);
    assert.equal(at.get("ValueQuestion").proposal.position.at, 3);
  });

  it("asks each proposal in turn, holds Import until the last, and sends what was answered", async () => {
    const at = openWith();
    await settle();
    at.get("HoldsQuestion").onRead(["asset"]);
    at.map();
    if (!at.find("TypeRuleQuestion"))
      at.has("Decide the first one")?.props.onClick();
    // The list of types comes once a rule asks for it.
    at.page.tree();
    await settle();
    const pump = at.get("TypeRuleQuestion");
    assert.equal(pump.rule.contains, "pump");
    assert.deepEqual(
      pump.types.map((type: { name: string }) => type.name),
      ["Pump", "Motor"],
    );
    pump.onConfirm({ contains: "coolant pump", type: PUMP, proposed: "pump" });
    assert.equal(
      at.get("LastAnswer").last,
      "Name contains “coolant pump” means Pump.",
    );
    const motor = at.get("TypeRuleQuestion");
    assert.equal(motor.rule.contains, "motor");
    motor.onReject();
    const parents = at.get("ParentsQuestion");
    assert.deepEqual(parents.parents, { column: 0 });
    parents.onConfirm({ column: 0 }, 1);
    assert.equal(at.find("ParentsQuestion"), undefined);
    await settle();
    at.page.tree();
    await settle();
    assert.deepEqual(mappingIn(at.previews)?.types, {
      rules: [{ contains: "coolant pump", type: PUMP, proposed: "pump" }],
    });
    assert.deepEqual(mappingIn(at.previews)?.parents, { column: 0 });
    assert.ok(at.has("Import 4 assets"));

    // Undo brings the last question back, and the import waits again.
    at.get("LastAnswer").onUndo();
    assert.ok(at.get("ParentsQuestion").reason);
    assert.equal(at.has("Import 4 assets"), undefined);
  });

  it("needs no answer with AI off, and lets the person say it all by hand", async () => {
    const at = openWith({ asks: false });
    await settle();
    elements(at.page.tree())
      .find(
        (e) => typeof e.type === "function" && e.type.name === "KindQuestion",
      )
      ?.props.onKind("asset");
    at.has("Decide the first one")?.props.onClick();
    at.get("IdentifyQuestion").onConfirm(0);
    elements(at.get("RecordGrid").columns.map((c: Drawn["props"]) => c.head))
      .find((e) => e.props["aria-label"] === "What Name holds")
      ?.props.onChange({ target: { value: "asset.name" } });
    await settle();
    at.page.tree();
    await settle();
    assert.ok(at.has("Import 4 assets"));
    assert.equal(mappingIn(at.previews)?.types, undefined);

    const [draft] = at.get("AssetsPanel").drafts;
    at.get("AssetsPanel").onTypes(draft);
    assert.equal(at.get("TypesQuestion").place.proposed, false);
    at.get("TypesQuestion").onConfirm({
      rules: [{ contains: "motor", type: MOTOR }],
    });
    at.get("AssetsPanel").onParents(at.get("AssetsPanel").drafts[0]);
    const byHand = at.get("ParentsQuestion");
    assert.deepEqual([byHand.reason, byHand.onReject], [null, undefined]);
    byHand.onConfirm({ column: 0 }, 1);
    await settle();
    at.page.tree();
    await settle();
    assert.deepEqual(mappingIn(at.previews)?.types?.rules, [
      { contains: "motor", type: MOTOR },
    ]);
    assert.deepEqual(mappingIn(at.previews)?.parents, { column: 0 });
  });
});

describe("the questions as a person reads them (#1495)", () => {
  const item = REGISTER();
  const draft = decidedAs(item, ASSETS);
  const place = {
    position: { at: 0, total: 3 },
    onMove: () => {},
    onClose: () => {},
    proposed: true,
  };
  const text = (part: Parameters<typeof createElement>[0], props: object) =>
    renderToStaticMarkup(createElement(part, props as never)).replace(
      /<[^>]+>/g,
      " ",
    );

  it("names the rule, the assets it reaches and their number", () => {
    const words = text(questions.TypeRuleQuestion as never, {
      draft,
      rule: {
        contains: "pump",
        type: { id: PUMP, name: "Pump" },
        reason: "<b>Bold</b> claim",
      },
      types: [],
      online: true,
      place,
      onConfirm: () => {},
      onReject: () => {},
    });
    assert.match(words, /Name contains “pump” means Pump/);
    assert.match(words, /Coolant pump.*Pump motor/);
    assert.doesNotMatch(words, /Belt fan/);
    assert.match(words, /Confirm for 2 assets.*Edit.*Reject/);
    assert.match(words, /&lt;b&gt;Bold/);
  });

  it("puts each child under its parent", () => {
    const words = text(questions.ParentsQuestion as never, {
      draft,
      parents: { column: 0 },
      reason: why,
      online: true,
      place,
      onConfirm: () => {},
      onReject: () => {},
    });
    assert.match(words, /1 asset looks like it sits under another/);
    assert.match(words, /PMP-204 .*PMP-204-MTR/);
    assert.match(words, /Confirm for 1 asset/);
  });

  it("names both types where one pair is all that clashes", () => {
    const both = [
      { contains: "pump", type: PUMP },
      { contains: "motor", type: MOTOR },
    ].reduce(assets.withRule, ASSETS);
    const words = text(questions.TypeClashQuestion as never, {
      draft: { ...draft, matches: [both] },
      nameOf: (id: string) => (id === PUMP ? "Pump" : "Motor"),
      onClose: () => {},
      onConfirm: () => {},
    });
    assert.match(words, /1 asset fits both Pump and Motor/);
  });
});
