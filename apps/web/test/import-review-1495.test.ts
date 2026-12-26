import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import type {
  AiSettingsView,
  DateOrder,
  ImportPreview,
  ImportReviewRequest,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import {
  type Draft,
  draftOf,
  type Matching,
  startMatching,
} from "../src/import-model.ts";
import { disclosureOf } from "../src/import-proposals-model.ts";
import * as model from "../src/import-review-model.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  unmountAll,
} from "./drive-component.ts";

const { NotYet } = await import("../src/import/NotYet.tsx");
const { OpenImport } = await import("../src/import/OpenImport.tsx");
const { ValueQuestion } = await import("../src/import/ValueQuestion.tsx");

const settle = () => new Promise((done) => setTimeout(done, 5));
const view = (on = true) =>
  ({
    mode: "on",
    status: { kind: "ready", provider: { id: "p", label: "Plant model" } },
    features: { import_matching: on },
  }) as unknown as AiSettingsView;

const file = (name: string, ...rows: string[]) => ({
  source: {
    name,
    sheet: null,
    rows: rows.map((cells, i) => ({ row: i + 1, cells: cells.split(",") })),
  },
  upload: { file_name: name, file: "QQ==" },
});
const PUMPS = () =>
  file(
    "pumps.csv",
    "Name,Installed On,Area",
    "Fan,03/04/2021,Bay",
    "Belt,25/12/2020,Bay",
  );
type Item = ReturnType<typeof file>;

const decidedDraft = (item: Item, order?: DateOrder): Draft => {
  const draft = draftOf(item, 1);
  assert.ok(draft.table);
  const matching: Matching = {
    ...startMatching(draft.table, "asset"),
    columns: ["name", "installed_on", "location"],
    identify: null,
    ...(order && { rules: [{ column: 1, order }] }),
  };
  return { ...draft, saved: null, matches: [matching] };
};

const answerTo = (
  { id, files }: ImportReviewRequest,
  order: DateOrder | null = "day",
) => ({
  id,
  outcome: "proposals",
  why: null,
  review: id,
  offer: { try_again: false, by_hand: true },
  dates: files.map((_, at) => ({
    target: `f${at + 1}s1c2`,
    file: at,
    sheet: null,
    header_row: 1,
    column: 1,
    rows: 1,
    proposal: order
      ? { group: "needs_a_look", values: [order], reason: "One can only be." }
      : { group: "cant_place" },
  })),
});

describe("which dates to ask about (#1486, #1495)", () => {
  it("waits for every column of every file, then names each open column of dates once", () => {
    const open = decidedDraft(PUMPS());
    const [matching] = open.matches as [Matching];
    const unfinished = {
      ...open,
      matches: [
        { ...matching, columns: ["name", "installed_on", ""] as const },
      ],
    };
    assert.equal(model.datesToAsk([unfinished], "a"), null);
    assert.equal(model.datesToAsk([open, unfinished], "a"), null);
    const asked = model.datesToAsk([open], "a");
    assert.equal(asked?.columns.length, 1);
    assert.deepEqual(asked?.request.files[0]?.sources[0]?.mappings, [
      {
        kind: "asset",
        columns: ["name", "installed_on", "location"],
        identify: null,
      },
    ]);
  });

  it("asks nothing where the person decided or the column doesn't say which", () => {
    const dates = (...cells: string[]) =>
      decidedDraft(
        file(
          "a.csv",
          "Name,Installed On,Area",
          ...cells.map((cell, at) => `P${at},${cell},Bay`),
        ),
      );
    assert.equal(model.datesToAsk([decidedDraft(PUMPS(), "day")], "a"), null);
    for (const cells of [
      ["03/04/2021"],
      ["25/12/2020"],
      ["03/04/2021", "25/12/2020", "12/25/2020"],
    ])
      assert.equal(model.datesToAsk([dates(...cells)], "a"), null);
  });

  it("reads one answer, and what the person did with it only while their order stands", () => {
    const draft = decidedDraft(PUMPS());
    const asked = model.datesToAsk([draft], "a");
    assert.ok(asked);
    const set = model.reviewSet(
      asked,
      "a",
      answerTo({ id: "a", ...asked.request }) as never,
    );
    const none = new Map();
    const ask = model.dateAsk(set, draft, 1, none);
    assert.ok(ask);
    assert.equal(ask.state, "proposed");
    assert.equal(model.dateAsk(set, draft, 2, none), null);
    assert.equal(model.verdictOn(ask, "day"), "accept");
    assert.equal(model.verdictOn(ask, "month"), "edit");
    const verdicts = new Map([[ask.key, "reject"]] as const);
    const rejected = model.dateAsk(set, draft, 1, verdicts);
    assert.ok(rejected);
    assert.equal(rejected.state, "rejected");
    // Picking the order it proposed after all is still a rejected proposal.
    assert.equal(model.verdictOn(rejected, "day"), "reject");

    assert.equal(model.reviewedAs(set, verdicts, [draft]), null);
    const ruled = decidedDraft(PUMPS(), "day");
    assert.deepEqual(model.reviewedAs(set, verdicts, [ruled]), {
      id: "a",
      verdicts: [{ target: "f1s1c2", verdict: "reject" }],
    });
    // Another header row or other rows make it another column.
    const other = decidedDraft(
      file("pumps.csv", "Name,Installed On,Area", "Fan,03/04/2021,Bay"),
      "day",
    );
    assert.equal(model.reviewedAs(set, verdicts, [other]), null);
    const [again] = model.withoutOrders([ruled], verdicts);
    assert.deepEqual(again?.matches[0]?.rules, []);
  });
});

describe("the question about dates", () => {
  afterEach(unmountAll);
  const draft = decidedDraft(PUMPS());
  const ask: model.DateAsk = {
    key: "k",
    state: "proposed",
    proposed: { order: "day", reason: "One can only be." },
  };
  const question = (over: object = {}) =>
    mount(ValueQuestion as Drawn["type"], {
      table: draft.table,
      matching: draft.matches[0],
      column: 1,
      ask,
      onReject: () => {},
      onClose: () => {},
      onConfirm: () => {},
      ...over,
    });
  const radios = (page: ReturnType<typeof mount>) =>
    elements(page.tree()).find((e) => "value" in e.props && e.props.onChange)
      ?.props;

  it("shows what the AI proposed and picks nothing", () => {
    const got: unknown[] = [];
    const page = question({ onConfirm: (rule: unknown) => got.push(rule) });
    assert.equal(radios(page)?.value, null);
    const answers = elements(page.tree()).find(
      (e) => typeof e.type === "function" && e.type.name === "Answers",
    )?.props;
    assert.equal(answers?.ready, false);
    assert.ok(answers?.onReject);
    const press = (key: string) =>
      elements(page.tree())
        .find((e) => e.type === "form")
        ?.props.onKeyDown({
          key,
          target: { closest: () => null },
          preventDefault() {},
        });
    press("c");
    assert.deepEqual(got, [], "`C` can't confirm what nobody picked");
    radios(page)?.onChange("day");
    press("c");
    assert.deepEqual(got, [{ column: 1, order: "day" }]);
  });

  it("has no Reject by hand, after a rejection, or when the AI couldn't tell", () => {
    for (const over of [
      { ask: null },
      { ask: { ...ask, state: "rejected" } },
      { ask: { key: "k", state: "cant_place", proposed: null } },
    ]) {
      const page = question(over);
      const answers = elements(page.tree()).find(
        (e) => typeof e.type === "function" && e.type.name === "Answers",
      )?.props;
      assert.equal(answers?.onReject, undefined);
      assert.equal(radios(page)?.value, null);
    }
  });
});

/** The first step's answer, with a field for each column of the one file. */
const columnsFor = (id: string, fields: readonly string[]) => ({
  id,
  outcome: "proposals",
  why: null,
  proposals: id,
  offer: { try_again: false, by_hand: true },
  files: [
    {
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
          kinds: { group: "needs_a_look", values: ["asset"], reason: "Heads." },
          split: null,
          columns: fields.map((field, index) => ({
            index,
            id: `f1s1c${index + 1}`,
            heading: ["Name", "Installed On", "Area"][index],
            proposal: {
              group: "needs_a_look",
              values: [field],
              reason: "Heads.",
            },
            manual: null,
          })),
        },
      ],
    },
  ],
});

describe("the open import with dates to ask about", () => {
  afterEach(unmountAll);
  const READY: ImportPreview = {
    outcomes: [],
    counts: { new: 2, no_change: 0, skipped: 0, left_out: 0, error: 0 },
    digest: "d",
  };

  function openWith({
    items = [PUMPS()],
    reply = (body: ImportReviewRequest): Response | Promise<Response> =>
      Response.json(answerTo(body)),
    gate = true,
    settings = () => view(),
    refuse = false,
    fields = null as readonly string[] | null,
    preview = READY,
  } = {}) {
    const asked: { body: ImportReviewRequest; signal: AbortSignal }[] = [];
    const previews: Record<string, unknown>[] = [];
    const runs: Record<string, unknown>[] = [];
    const said: string[] = [];
    let mismatch = refuse;
    const api = createImportApi(async (url, init) => {
      const body = JSON.parse(String(init?.body));
      if (String(url).endsWith("/preview")) {
        previews.push(body);
        if (body.review && mismatch) {
          mismatch = false;
          return Response.json({ error: "review_mismatch" }, { status: 409 });
        }
        return Response.json(preview);
      }
      if (String(url).endsWith("/review")) {
        asked.push({ body, signal: init?.signal as AbortSignal });
        return reply(body);
      }
      if (String(url).endsWith("/proposals"))
        return Response.json(
          fields
            ? columnsFor(body.id, fields)
            : {
                id: body.id,
                outcome: "by_hand",
                why: "nothing_to_send",
                proposals: null,
                offer: { try_again: false, by_hand: true },
                files: [],
              },
        );
      runs.push(body);
      return Response.json({ error: "nothing_new" }, { status: 409 });
    });
    const page = mount(OpenImport as Drawn["type"], {
      siteId: "site",
      siteName: "Plant",
      sets: [],
      open: { items, issues: [] },
      api,
      online: true,
      compact: false,
      narrow: false,
      heading: { current: null },
      onSay: (words: string) => said.push(words),
      onLost: () => {},
      onDone: () => {},
      gate: gate
        ? {
            disclosed: disclosureOf(view()),
            sheets: new Map(items.map(({ upload }) => [upload, [null]])),
            ai: { settings: async () => ({ ok: true, value: settings() }) },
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
    const head = (label: string, value: string) => {
      elements(get("RecordGrid").columns.map((c: Drawn["props"]) => c.head))
        .find((e) => e.props["aria-label"] === `What ${label} holds`)
        ?.props.onChange({ target: { value } });
      page.tree();
    };
    /** Reads the one file as assets and gives each column its field. */
    const match = () => {
      const holds = find("HoldsQuestion");
      const by = holds ? elements(holds.byHand)[0]?.props : get("KindQuestion");
      by?.onKind("asset");
      page.tree();
      button(page.tree(), "Decide the first one")?.props.onClick();
      get("IdentifyQuestion").onConfirm(null);
      head("Name", "asset.name");
      head("Installed On", "asset.installed_on");
      head("Area", "asset.location");
    };
    const importNow = async () => {
      page.tree();
      await settle();
      button(page.tree(), "Import 2 assets")?.props.onClick();
      await get("Modal").onSubmit({ preventDefault: () => {} });
      page.tree();
    };
    page.tree();
    return {
      page,
      asked,
      previews,
      runs,
      said,
      find,
      get,
      match,
      importNow,
      first: () => button(page.tree(), "Decide the first one")?.props.onClick(),
      /** Whether `Import` waits for an answer. */
      blocked: () =>
        elements(page.tree()).find(
          (e) =>
            e.type === "button" &&
            /^Import/.test(String([e.props.children].flat()[0])),
        )?.props.disabled === true,
      status: () => get("DatesStatus").review.state?.is,
    };
  }

  it("asks once every column has an answer, and only then opens the dates", async () => {
    const at = openWith();
    await settle();
    at.match();
    assert.equal(at.find("ValueQuestion"), undefined, "columns come first");
    assert.equal(at.status(), "waiting");
    await settle();
    assert.equal(at.asked.length, 1);
    assert.deepEqual(Object.keys(at.asked[0]?.body ?? {}).sort(), [
      "files",
      "id",
    ]);
    at.page.tree();
    assert.equal(
      at.said.at(-1),
      "The AI’s proposals are in. 1 column needs a look.",
    );
    assert.ok(at.blocked());
    at.first();
    assert.equal(at.get("ValueQuestion").ask.state, "proposed");
  });

  it("sends what the person did with the preview and the import alike", async () => {
    for (const [order, verdict, rejects] of [
      ["day", "accept", false],
      ["month", "edit", false],
      ["day", "reject", true],
      ["month", "reject", true],
    ] as const) {
      const at = openWith();
      await settle();
      at.match();
      await settle();
      at.first();
      if (rejects) {
        at.get("ValueQuestion").onReject();
        assert.equal(at.get("ValueQuestion").ask.state, "rejected");
        assert.ok(at.blocked());
      }
      at.get("ValueQuestion").onConfirm({ column: 1, order });
      assert.equal(at.said.at(-1), `Installed On is read ${order} first.`);
      await at.importNow();
      const review = {
        id: at.asked[0]?.body.id,
        verdicts: [{ target: "f1s1c2", verdict }],
      };
      assert.deepEqual(at.previews.at(-1)?.review, review);
      assert.deepEqual(at.runs[0]?.review, review);
      assert.equal(at.asked.length, 1);
      unmountAll();
    }
  });

  it("takes an answer back with its verdict", async () => {
    const at = openWith();
    await settle();
    at.match();
    await settle();
    at.first();
    at.get("ValueQuestion").onReject();
    at.get("LastAnswer").onUndo();
    assert.equal(at.get("ValueQuestion").ask.state, "proposed");
    at.get("ValueQuestion").onConfirm({ column: 1, order: "month" });
    at.get("LastAnswer").onUndo();
    assert.equal(at.get("ValueQuestion").ask.state, "proposed");
    assert.ok(at.blocked());
    at.get("ValueQuestion").onConfirm({ column: 1, order: "day" });
    await at.importNow();
    assert.deepEqual(
      (at.runs[0]?.review as { verdicts: unknown } | undefined)?.verdicts,
      [{ target: "f1s1c2", verdict: "accept" }],
    );
  });

  it("opens no question while the answer is on its way, and opens it once nothing is", async () => {
    const fields = ["asset.name", "asset.installed_on", "asset.location"];
    const run = async (item: Item) => {
      const at = openWith({ items: [item], fields });
      await settle();
      const holds = at.get("HoldsQuestion");
      holds.onRead(holds.ask.values);
      at.first();
      at.get("IdentifyQuestion").onConfirm(null);
      for (let n = 0; n < 5 && at.find("ColumnQuestion"); n++) {
        const { ask, onConfirm } = at.get("ColumnQuestion");
        onConfirm(ask.fields);
      }
      return at;
    };
    const waits = await run(PUMPS());
    assert.equal(waits.find("ValueQuestion"), undefined);
    await settle();
    assert.equal(waits.find("ValueQuestion"), undefined, "it moves nothing");
    waits.first();
    assert.equal(waits.get("ValueQuestion").ask.state, "proposed");
    unmountAll();

    const byHand = await run(
      file("pumps.csv", "Name,Installed On,Area", "Fan,03/04/2021,Bay"),
    );
    assert.equal(byHand.get("ValueQuestion").ask, null);
    await settle();
    assert.deepEqual(byHand.asked, []);
  });

  it("lets the person decide while it waits, and then records nothing about the AI", async () => {
    const at = openWith({ reply: () => new Promise(() => {}) });
    await settle();
    at.match();
    await settle();
    at.first();
    assert.equal(at.get("ValueQuestion").ask, null);
    at.get("ValueQuestion").onConfirm({ column: 1, order: "day" });
    at.page.tree();
    await settle();
    assert.equal(at.asked[0]?.signal.aborted, true);
    await at.importNow();
    assert.ok(!("review" in (at.runs[0] ?? {})));
    assert.equal(at.find("Unrecorded"), undefined);
  });

  it("asks nothing when the page said nothing is sent, or matching went off since", async () => {
    for (const over of [{ gate: false }, { settings: () => view(false) }]) {
      const at = openWith(over);
      await settle();
      at.match();
      await settle();
      assert.deepEqual(at.asked, []);
      assert.equal(at.status(), undefined, "it says so once");
      at.first();
      assert.equal(at.get("ValueQuestion").ask, null);
      at.get("ValueQuestion").onConfirm({ column: 1, order: "day" });
      await at.importNow();
      assert.ok(!("review" in (at.runs[0] ?? {})));
      unmountAll();
    }
  });

  it("offers to ask again with the same id after an outage, and goes on by hand", async () => {
    let up = false;
    const at = openWith({
      reply: (body) =>
        Response.json(
          up
            ? answerTo(body)
            : {
                ...answerTo(body),
                outcome: "try_again",
                why: "unreachable",
                review: null,
                offer: { try_again: true, by_hand: true },
                dates: [],
              },
        ),
    });
    await settle();
    at.match();
    await settle();
    assert.equal(at.status(), "down");
    up = true;
    at.get("DatesStatus").review.again();
    at.page.tree();
    await settle();
    assert.equal(at.status(), "answered");
    assert.equal(at.asked.length, 2);
    assert.equal(at.asked[0]?.body.id, at.asked[1]?.body.id);
  });

  it("asks for the dates again when Hum refuses the review, and says so before the import", async () => {
    const at = openWith({ refuse: true });
    await settle();
    at.match();
    await settle();
    at.first();
    at.get("ValueQuestion").onConfirm({ column: 1, order: "day" });
    at.page.tree();
    await settle();
    assert.equal(at.status(), "misfit");
    assert.ok(at.blocked(), "the order needs an answer again");
    at.first();
    assert.equal(at.get("ValueQuestion").ask, null);
    at.get("ValueQuestion").onConfirm({ column: 1, order: "day" });
    at.page.tree();
    await settle();
    button(at.page.tree(), "Import 2 assets")?.props.onClick();
    assert.ok(at.find("Modal"));
    assert.ok(
      elements(at.get("Modal").body).some(
        (e) => typeof e.type === "function" && e.type.name === "Unrecorded",
      ),
    );
  });

  it("names what can't come in yet before the import, with AI off", async () => {
    const not_yet = [
      {
        source: "pumps.csv",
        columns: [{ index: 2, holds: "pm" as const }],
        parents: { asset: 1 },
      },
    ];
    const at = openWith({ gate: false, preview: { ...READY, not_yet } });
    at.match();
    if (at.find("ValueQuestion"))
      at.get("ValueQuestion").onConfirm({ column: 1, order: "day" });
    at.page.tree();
    await settle();
    button(at.page.tree(), "Import 2 assets")?.props.onClick();
    const drawn = elements(at.get("Modal").body).find(
      (e) => typeof e.type === "function" && e.type.name === "NotYet",
    );
    assert.deepEqual(drawn?.props.found, not_yet);
    const text = JSON.stringify(
      mount(NotYet as Drawn["type"], drawn?.props ?? {}).tree(),
    );
    assert.match(text, /can’t import PM schedules yet: Area/);
    assert.match(text, /1 asset in pumps.csv looks like it sits under another/);
  });
});

it("never says Hum or the AI is sure", () => {
  const words = readFileSync(
    new URL("../../../packages/i18n/src/messages/en/web.ts", import.meta.url),
    "utf8",
  )
    .split('\n  "')
    .filter((line) => /^web\.import\.(ai|notYet)\./.test(line));
  assert.ok(words.length > 60, String(words.length));
  for (const line of words)
    assert.doesNotMatch(line, /\b(sure|certain|confident|guarantee)/i);
});
