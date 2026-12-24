import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { ReportCombination, ReportCombinationAnswer } from "@hum/session";
import * as session from "@hum/session";
import {
  type CombinedReply,
  type CombinedReportSource,
  combinedReportSource,
} from "../src/reports/combined-report-api.ts";
import * as model from "../src/reports/combined-report-model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HELD = uuid(101);
const ELSEWHERE = uuid(102);

const item: ReportCombination = {
  id: uuid(1),
  title: null,
  chart: "table",
  dates: { kind: "days", days: 7 },
  report: {
    activity: "with_work_orders",
    filters: [],
    group: "work_order.status",
    measures: [{ kind: "count", record: "asset" }, { kind: "hours_worked" }],
  },
  credit: "hours",
};
const held = { id: HELD, code: "WO-1", name: "Inspect belt" };
const elsewhere = { id: ELSEWHERE, code: "WO-2", name: "Grease bearing" };
const conveyor = { id: uuid(201), code: "CV-04", name: "Conveyor 04" };
const listOf = <T>(...rows: T[]) => ({ count: rows.length, rows });
const count = (value: number) => ({
  value,
  unit: { kind: "count" as const },
  missing: 0,
});
const noHours = { value: null, unit: { kind: "hours" as const }, missing: 1 };
const answer: ReportCombinationAnswer = {
  as_of: "2026-12-22T10:00:00.000Z",
  period: { from: "2026-12-16", to: "2026-12-22" },
  words: {
    measures: ["Assets", "Hours worked"],
    group: "Status",
    filters: ["Priority: 1"],
  },
  figures: {
    state: "available",
    coverage: { complete: true },
    totals: [count(1), { value: 4, unit: { kind: "hours" }, missing: 1 }],
    overlaps: [true, false],
    groups: [
      {
        label: "Approved",
        figures: [count(1), noHours],
        assets: listOf(conveyor),
        work_orders: { count: 3, rows: [held, elsewhere] },
      },
    ],
    groups_count: 1,
    assets: listOf(conveyor),
    work_orders: listOf(held, elsewhere),
    left_out: { labour: 0, parts: 0 },
  },
  credit: {
    method: "hours",
    work_orders: 2,
    credited: 1,
    uncredited: listOf(elsewhere),
    running: 0,
    overlaps: false,
    people: [
      {
        id: uuid(301),
        name: "Sample Dana",
        credit: 0.75,
        work_orders: listOf(held),
      },
    ],
  },
};
const ok: CombinedReply = { kind: "ok", value: answer };
const refused = (error: string): CombinedReply => ({
  kind: "refused",
  error: { error },
});

const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced" } as never,
};
const stubs = (...names: string[]) =>
  Object.fromEntries(
    names.map((name) => [
      name,
      {
        [name]: (props: Record<string, unknown>) =>
          h("View", { children: props.children ?? [] }),
      }[name],
    ]),
  );
const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter(({ type }) => typeof type === "function" && type.name === name)
    .map(({ props }) => props);
const texts = (drawn: Drawn) =>
  drawn.parts
    .filter(({ type }) => type === "HumText")
    .map(({ props }) => props.children);
const last = (frames: Drawn[]): Drawn => {
  const drawn = frames.at(-1);
  assert.ok(drawn);
  return drawn;
};
const press = (props: Record<string, unknown> | undefined) => {
  assert.ok(typeof props?.onPress === "function");
  props.onPress();
};
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("the combined records request", () => {
  it("sends the published settings to this site and reads the answer", async () => {
    const sent: unknown[] = [];
    const source = combinedReportSource(
      "https://hum.example.test",
      "token",
      "s 1",
      () => assert.fail("signed out"),
      {
        fetch: async (url, init) => {
          sent.push([init.method, url, JSON.parse(String(init.body))]);
          assert.equal(
            new Headers(init.headers).get("authorization"),
            "Bearer token",
          );
          return Response.json(answer);
        },
      },
    );
    assert.deepEqual(
      await source.answer(item, new AbortController().signal),
      ok,
    );
    assert.deepEqual(sent, [
      [
        "POST",
        "https://hum.example.test/api/sites/s%201/report-combinations",
        item,
      ],
    ]);
  });

  it("says which setting Hum refused", async () => {
    const source = combinedReportSource(
      "https://hum.example.test",
      "token",
      "s1",
      () => {},
      {
        fetch: async () =>
          Response.json(
            { error: "bad_request", field: "period" },
            { status: 400 },
          ),
      },
    );
    const reply = await source.answer(item, new AbortController().signal);
    assert.ok(reply.kind === "refused");
    assert.equal(model.combinedProblem(reply), "period");
  });
});

function section() {
  const waiting: ((reply: CombinedReply) => void)[] = [];
  const signals: AbortSignal[] = [];
  const lost: string[] = [];
  const opened: string[] = [];
  const source: CombinedReportSource = {
    answer: (_, signal) => {
      signals.push(signal);
      return new Promise((resolve) => waiting.push(resolve));
    },
    onLost: (error) => lost.push(error),
  };
  const props = {
    source,
    items: [item],
    live: true,
    covered: false,
    timeZone: "UTC",
    openable: new Set([HELD]),
    onOpenOrder: (id: string) => opened.push(id),
  };
  const mounted = mount(
    world,
    "reports/CombinedReports.tsx",
    "CombinedReports",
    {
      ...session,
      ...model,
      t,
      usePad: () => null,
      spokenText: (text: unknown) => text,
      ...stubs(
        "FormSheet",
        "InfoRow",
        "Note",
        "ReportCard",
        "Section",
        "TextAction",
      ),
      FIRST_ROWS: 12,
    },
    ["reports/ReportParts.tsx"],
  );
  const draw = (over: Partial<typeof props> = {}) => {
    Object.assign(props, over);
    return last(mounted.show(() => ({ ...props })));
  };
  const reply = async (given: CombinedReply) => {
    waiting.at(-1)?.(given);
    await settled();
    return draw();
  };
  return { draw, reply, waiting, signals, lost, opened };
}

const shows = (drawn: Drawn) => named(drawn, "InfoRow").length > 0;

describe("combined records in a published report", () => {
  it("labels their own dates and filters, apart from the report's", async () => {
    const { draw, reply } = section();
    assert.ok(
      texts(draw()).includes(t("mobile.customReport.combined.loading")),
    );
    const said = texts(await reply(ok));
    for (const text of [
      t("mobile.customReport.combined.separate"),
      t("mobile.customReport.combined.raised", {
        from: session.dayWithYear("2026-12-16"),
        to: session.dayWithYear("2026-12-22"),
      }),
      t("mobile.customReport.combined.onlyAssets", {
        activity: session.workOrderActivityText("with_work_orders"),
      }),
      "Priority: 1",
    ])
      assert.ok(said.includes(text), text);
  });

  it("opens the records behind a group, and only work orders this phone holds", async () => {
    const { draw, reply, opened } = section();
    draw();
    const shown = await reply(ok);
    assert.equal(named(shown, "FormSheet").length, 0);
    press(named(shown, "InfoRow").find(({ label }) => label === "Approved"));
    const sheet = draw();
    assert.equal(
      named(sheet, "FormSheet")[0]?.title,
      t("mobile.customReport.combined.records.for", { name: "Approved" }),
    );
    const [assets, orders] = named(sheet, "Section");
    assert.equal(assets?.count, 1);
    assert.equal(orders?.count, 3);
    assert.ok(
      String(orders?.foot).includes(
        t("mobile.customReport.combined.records.more", { count: 1 }),
      ),
    );
    const row = (label: string) =>
      named(sheet, "InfoRow").find((each) => each.label === label);
    press(row("Inspect belt"));
    assert.deepEqual(opened, [HELD]);
    assert.equal(row("Grease bearing")?.onPress, undefined);
    assert.equal(named(draw({ covered: true }), "FormSheet").length, 0);
    assert.equal(named(draw({ covered: false }), "FormSheet").length, 1);
  });

  it("hides figures and open records at once when access can't be checked", async () => {
    const { draw, reply, waiting } = section();
    draw();
    press(named(await reply(ok), "TextAction").at(-1));
    assert.equal(named(draw(), "FormSheet").length, 1);

    const offline = draw({ live: false });
    assert.equal(shows(offline), false);
    assert.equal(named(offline, "FormSheet").length, 0);
    assert.equal(
      named(offline, "ReportCard")[0]?.title,
      t("mobile.customReport.combined.title"),
    );
    assert.equal(
      named(offline, "Note")[0]?.body,
      t("mobile.customReport.combined.withheld"),
    );

    assert.equal(shows(draw({ live: true })), false);
    assert.equal(waiting.length, 2);
    assert.equal(shows(await reply(ok)), true);
  });

  it("drops an answer that lands after the connection went", async () => {
    const { draw, reply, signals } = section();
    draw();
    draw({ live: false });
    assert.equal(signals[0]?.aborted, true);
    assert.equal(shows(await reply(ok)), false);
    assert.equal(shows(draw({ live: true })), false);
  });

  for (const [why, reply, problem] of [
    ["access ends", refused("not_found"), "gone"],
    ["Hum can't be reached", { kind: "unreachable" }, "failed"],
  ] as const)
    it(`clears the figures when ${why} on the next read`, async () => {
      const at = section();
      at.draw();
      await at.reply(ok);
      const again = at.draw({ items: [structuredClone(item)] });
      assert.equal(at.waiting.length, 2);
      assert.equal(shows(again), true);
      const cleared = await at.reply(reply);
      assert.equal(shows(cleared), false);
      const [note] = named(cleared, "Note");
      assert.equal(
        note?.body,
        t(`mobile.customReport.combined.problem.${problem}`),
      );
      assert.equal(note?.action !== undefined, problem === "failed");
    });

  it("reports a lost sign-in", async () => {
    const { draw, reply, lost } = section();
    draw();
    assert.equal(shows(await reply(refused("session_ended"))), false);
    assert.deepEqual(lost, ["session_ended"]);
  });

  it("gives no figures or records when Hum can't tell what is hidden", async () => {
    const { draw, reply } = section();
    draw();
    const shown = await reply({
      kind: "ok",
      value: {
        ...answer,
        figures: {
          state: "unavailable",
          coverage: { complete: false, reason: "restricted" },
        },
        credit: null,
      },
    });
    assert.equal(shows(shown), false);
    assert.equal(named(shown, "TextAction").length, 0);
    assert.equal(
      named(shown, "Note")[0]?.body,
      session.reportCoverageText({ complete: false, reason: "restricted" }),
    );
  });
});

describe("the words beside combined figures", () => {
  it("never shows an unknown figure as zero", () => {
    assert.equal(
      model.combinedFigureText(noHours),
      t("mobile.customReport.combined.notRecorded"),
    );
    assert.equal(model.combinedFigureText(count(0)), "0");
    assert.equal(
      model.combinedFigureText({
        value: null,
        unit: { kind: "quantity", unit: null },
        missing: 0,
      }),
      t("mobile.customReport.combined.mixedUnits"),
    );
  });

  it("keeps shared credit and uncredited work apart, each with its records", () => {
    const credit = model.combinedScopes(answer)?.credit ?? [];
    assert.deepEqual(
      credit.map(({ label, work_orders }) => [label, work_orders.rows[0]?.id]),
      [
        ["Sample Dana", HELD],
        [session.uncreditedText("hours"), ELSEWHERE],
      ],
    );
    assert.match(credit[0]?.detail ?? "", /0\.75/);
  });
});

describe("the open report's combined section", () => {
  const source: CombinedReportSource = {
    answer: async () => ok,
    onLost: () => {},
  };
  const report = { id: uuid(2), definition: { charts: [], combined: [item] } };
  const page = (
    state: Record<string, unknown> = {},
    props: Record<string, unknown> = {},
  ) =>
    named(
      last(
        mount(world, "reports/CustomReportScreen.tsx", "OpenPage", {
          t,
          usePad: () => null,
          shownCharts: () => [],
          ...stubs(
            "CombinedReports",
            "CustomReportControls",
            "Note",
            "TextAction",
          ),
        }).show(() => ({
          store: { views: () => ({ state: "loading" }) },
          combined: source,
          state: {
            report,
            definition: { charts: [] },
            pages: { tabs: [] },
            running: false,
            unchecked: false,
            back: null,
            ...state,
          },
          timeZone: "UTC",
          online: true,
          covered: false,
          openable: null,
          onOpenOrder: () => {},
          onPinned: () => {},
          ...props,
        })),
      ),
      "CombinedReports",
    );

  it("uses the published settings, whatever the reader's chart filters are", () => {
    const [shown] = page({
      definition: { charts: [], combined: [{ ...item, title: "Changed" }] },
    });
    assert.equal(shown?.items, report.definition.combined);
    assert.equal(shown?.live, true);
  });

  it("is live only while Hum can be reached and has checked the report", () => {
    assert.equal(page({}, { online: false })[0]?.live, false);
    assert.equal(page({ unchecked: true })[0]?.live, false);
  });

  it("is left out of a report without any", () => {
    assert.equal(
      page({ report: { ...report, definition: { charts: [] } } }).length,
      0,
    );
  });
});

describe("combined records in the signed-in app", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

  function screen() {
    const lost: string[] = [];
    const hum = {
      asked: 0,
      reply: async (): Promise<Response> => Response.json(answer),
    };
    const combined = combinedReportSource(
      "https://hum.example.test",
      "token",
      "s1",
      (error) => lost.push(error),
      {
        fetch: () => {
          hum.asked += 1;
          return hum.reply();
        },
      },
    );
    const state = {
      kind: "open",
      report: {
        id: uuid(2),
        name: "Sample weekly report",
        definition: { charts: [], combined: [item] },
      },
      definition: { charts: [] },
      pages: { tabs: [] },
      running: false,
      unchecked: false,
      back: null,
    };
    const store = {
      state: () => state,
      ready: () => null,
      recheck: async () => {},
      views: () => ({ state: "loading" }),
    };
    const mounted = mount(
      world,
      "reports/CustomReportScreen.tsx",
      "CustomReportScreen",
      {
        ...session,
        ...model,
        t,
        usePad: () => null,
        useComplianceStore: () => {},
        shownCharts: () => [],
        FIRST_ROWS: 12,
        spokenText: (text: unknown) => text,
        AppState: { addEventListener: () => ({ remove: () => {} }) },
        ...stubs(
          "CustomReportControls",
          "FormSheet",
          "InfoRow",
          "Layer",
          "Note",
          "PushedPage",
          "RecordsSheet",
          "ReportCard",
          "RunStatus",
          "Section",
          "TextAction",
        ),
      },
      ["reports/CombinedReports.tsx", "reports/ReportParts.tsx"],
    );
    const draw = (online = true) =>
      last(
        mounted.show(() => ({
          store,
          combined,
          siteName: "Sample site",
          timeZone: "UTC",
          online,
          covered: false,
          backLabel: "Reports",
          openable: new Set([HELD]),
          onOpenOrder: () => {},
          onPinned: () => {},
          onClose: () => {},
        })),
      );
    const arrive = async () => {
      for (let turn = 0; turn < 10; turn++) await settled();
    };
    return { hum, lost, draw, arrive, close: mounted.unmount };
  }

  it("reads them online, hides them offline and asks again on return", async () => {
    const { hum, lost, draw, arrive } = screen();
    draw();
    await arrive();
    assert.equal(shows(draw()), true);
    assert.equal(hum.asked, 1);
    assert.equal(shows(draw(false)), false);
    assert.equal(hum.asked, 1);
    assert.equal(shows(draw()), false);
    assert.equal(hum.asked, 2);
    await arrive();
    assert.equal(shows(draw()), true);
    assert.deepEqual(lost, []);
  });

  it("asks nothing while the report opens offline", async () => {
    const { hum, draw, arrive } = screen();
    draw(false);
    await arrive();
    assert.equal(shows(draw(false)), false);
    assert.equal(hum.asked, 0);
  });

  it("passes on an ended session, and nothing after the page closes", async () => {
    const ended = async () =>
      Response.json({ error: "session_ended" }, { status: 401 });
    const open = screen();
    open.hum.reply = ended;
    open.draw();
    await open.arrive();
    assert.equal(shows(open.draw()), false);
    assert.deepEqual(open.lost, ["session_ended"]);

    const closed = screen();
    closed.hum.reply = ended;
    closed.draw();
    closed.close();
    await closed.arrive();
    assert.equal(closed.hum.asked, 1);
    assert.deepEqual(closed.lost, []);
  });

  it("belong to the same person, site and access as the open report", () => {
    assert.match(
      source("SignedIn.tsx"),
      /const reportsOverview = useMemo\(\(\) => \{\s*if \(!siteId \|\| !backlogFor\) return null;[\s\S]*?combined: combinedReportSource\(server, token, siteId, lost\),[\s\S]*?\}, \[server, token, personId, siteId, backlogFor\]\);/,
    );
    assert.match(
      source("shell/PhoneShell.tsx"),
      /<CustomReportScreen\s+store=\{reader\}\s+combined=\{reportsOverview\?\.combined \?\? null\}/,
    );
  });
});
