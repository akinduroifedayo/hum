import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type CrewHomeData,
  type CrewOrder,
  createMonitor,
  crewHomeView,
  currentSite,
  DEFAULT_HOLD_REASONS,
  defaultPrioritySetting,
  type MonitorState,
  type MyRequest,
  type MyWork,
  openingBacklogView,
  type Role,
  roles,
  type Session,
  sampleSession,
  type WorkOrder,
  type WorkOrderTime,
  withRole,
} from "@hum/session";
import type { ComponentProps } from "react";
import ts from "typescript";
import { memoryStore, webRequestReadMarks } from "../src/device.ts";
import {
  createFirstWeekStore,
  type FirstWeekState,
  firstWeekStepShown,
} from "../src/home/first-week-store.ts";
import type { FilledButton } from "../src/home/home-model.ts";
import { homeJobsOf } from "../src/home-jobs.ts";
import { createMyRequests } from "../src/my-requests-controller.ts";
import { requestsCopy } from "../src/requests-copy.ts";
import type { DetailState } from "../src/work-orders-model.ts";
import { firstWeek, SITE } from "./first-week-sample.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { CrewSections, GuestWork, ShiftSections, SiteWork } = await import(
  "../src/home/HomeWork.tsx"
);
const { filledButton, homeButtons, homeSections } = await import(
  "../src/home/home-model.ts"
);
const { RequestsView } = await import("../src/home/HomeRequests.tsx");
const { FirstWeekPanel } = await import("../src/home/FirstWeek.tsx");

const NOW = new Date("2026-12-22T15:00:00.000Z");
const AT = NOW.toISOString();
const ME = "00000000-0000-4000-8000-000000000101";
const MATE = "00000000-0000-4000-8000-000000000102";
const site = currentSite(sampleSession);

const context = {
  siteId: site.id,
  timeZone: site.time_zone,
  online: true,
  now: NOW,
  openOrder: () => {},
};

function order(id: string, over: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id,
    site_id: site.id,
    code: `WO-${id}`,
    asset_id: null,
    location_id: "line-1",
    title: `Job ${id}`,
    work_type: "corrective",
    sub_type_id: null,
    description: `About ${id}`,
    estimated_hours: 1,
    status: "scheduled",
    status_since: "2026-12-22T08:00:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-21T08:00:00.000Z",
    finish_by: "2026-12-30T08:00:00.000Z",
    lead_id: ME,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: "2026-12-22",
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: [],
    follow_up_of: null,
    created_by: MATE,
    created_at: "2026-12-21T08:00:00.000Z",
    version: 1,
    ...over,
  };
}

const timing = (work_order_id: string, person_id: string): WorkOrderTime => ({
  id: "time-1",
  site_id: site.id,
  work_order_id,
  person_id,
  kind: "start",
  started_at: "2026-12-22T14:15:00.000Z",
  ended_at: null,
  hold_id: null,
  stop_reason: null,
  created_by: person_id,
  created_at: "2026-12-22T14:15:00.000Z",
});

const loaded = (
  work_order: WorkOrder,
  time: WorkOrderTime[] = [],
): DetailState => ({
  kind: "loaded",
  at: AT,
  detail: {
    work_order,
    events: [],
    media: [],
    holds: [],
    time,
    late_time: [],
    closeout: null,
    late_closeout: [],
  },
});

const worksOf = (
  work_orders: WorkOrder[],
  details: Record<string, DetailState> = {},
) => ({
  list: {
    kind: "loaded" as const,
    at: AT,
    view: {
      work_orders,
      sub_types: [],
      priority_setting: defaultPrioritySetting,
      shifts: [],
      crews: [],
      people: [],
    },
  },
  details,
  loadDetail: () => {},
  reload: () => {},
  logTime: async () => ({ ok: true as const }),
});

/** One card's markup, by its title. */
const cardOf = (html: string, title: string) => {
  const card = html
    .split('<section class="home-card"')
    .find((part) => new RegExp(`<h2[^>]*>${title}<`).test(part));
  assert.ok(card, title);
  return card;
};
const isDark = (card: string) =>
  card.slice(0, card.indexOf(">")).includes("data-lifted");
const darkCards = (html: string) => html.split("data-lifted").length - 1;
const filled = (html: string) =>
  [...html.matchAll(/class="hum-btn"[^>]*>(?:<svg.*?<\/svg>)?([^<]*)/g)].map(
    ([, words]) => words,
  );
/** Each group's heading, its count, and the titles of the rows under it. */
const groupsOf = (html: string) =>
  [
    ...html.matchAll(
      /<h3 class="home-group-head">([^<]*) <span>(\d+)<\/span><\/h3><ul class="home-rows">(.*?)<\/ul>/g,
    ),
  ].map(([, label, count, rows]) => ({
    label,
    count: Number(count),
    titles: [...(rows ?? "").matchAll(/<strong>([^<]*)/g)].map(
      ([, title]) => title,
    ),
  }));

const CATEGORIES = ["Labour", "Travel"].map((name) => ({
  key: name.toLowerCase(),
  name,
  multiplier: "1",
  retired_at: null,
  retired_by: null,
}));
const shiftInput = (
  works: ReturnType<typeof worksOf>,
  session: Session,
  job: string | null,
) => ({
  session,
  personId: ME,
  works,
  chosen: job,
  holdReasons: DEFAULT_HOLD_REASONS,
  now: NOW,
});
const shift = (
  works: ReturnType<typeof worksOf>,
  {
    job = null,
    online = true,
    session = withRole(sampleSession, "Technician"),
    categories = CATEGORIES,
    fill = "timer",
  }: {
    job?: string | null;
    online?: boolean;
    session?: Session;
    categories?: typeof CATEGORIES;
    fill?: FilledButton | null;
  } = {},
) => {
  const input = shiftInput(works, session, job);
  return renderToStaticMarkup(
    createElement(ShiftSections, {
      works,
      input,
      jobs: homeJobsOf(input),
      categories,
      onChoose: () => {},
      filled: fill,
      context: { ...context, online },
    }),
  );
};

const crewJob = (id: string, over: Partial<CrewOrder> = {}): CrewOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "scheduled",
  priority: 3,
  finish_by: AT,
  scheduled_day: "2026-12-22",
  scheduled_start_time: null,
  asset: "Sample filler",
  location: "Sample line",
  hold: null,
  unmet: [],
  ...over,
});
const holding = (...held: Role[]): Session => ({
  ...sampleSession,
  rolesAt: {
    ...sampleSession.rolesAt,
    [sampleSession.currentSiteCode]: held,
  },
});
/** Home's reads with the crew's as given, or still on its way, failed, or too old to show. */
const crewRead = (
  mine: MyWork | null,
  over: Partial<CrewHomeData> | "loading" | "failed" | "expired" = {},
) => {
  const { filters } = openingBacklogView;
  const noRead = async () => ({ kind: "failed", reason: "failed" }) as const;
  const monitor = createMonitor({
    reads: { widget: noRead, pin: noRead },
    filters,
  });
  const initial = monitor.current();
  monitor.close();
  const data: CrewHomeData = {
    today: "2026-12-22",
    mine,
    led: [],
    attention: [],
    supervised: [],
    orders: [
      crewJob("active", { status: "in_progress" }),
      crewJob("first", { status: "complete" }),
      crewJob("second", { status: "complete" }),
      crewJob("held", {
        status: "on_hold",
        hold: { reason: "Waiting for a fitting", since: AT },
      }),
    ],
    ...(typeof over === "string" ? {} : over),
  };
  const state: MonitorState = {
    ...initial,
    widgets: {
      ...initial.widgets,
      crew: {
        ...initial.widgets.crew,
        value:
          typeof over === "string"
            ? null
            : { site_id: site.id, as_of: AT, filters, data },
        failure: over === "failed" ? "failed" : null,
        expired: over === "expired",
      },
    },
  };
  return { monitor, state };
};
const crew = (
  session: Session,
  mine: MyWork | null,
  over: Parameters<typeof crewRead>[1] = {},
  works: ReturnType<typeof worksOf> | null = null,
  fill: FilledButton | null = "review",
  props: Partial<ComponentProps<typeof CrewSections>> = {},
) => {
  const { monitor, state } = crewRead(mine, over);
  return renderToStaticMarkup(
    createElement(CrewSections, {
      show: ["my_work", "reviews", "crew"],
      session,
      monitor,
      state,
      works,
      beside: null,
      filled: fill,
      context,
      ...props,
    }),
  );
};

const request = (id: string, over: Partial<MyRequest> = {}): MyRequest => ({
  id,
  place: { kind: "asset", name: "Case Packer", code: "AST-0004" },
  label: "aAAAAAAAAAAAAAAAAAAAAAA",
  description: `Report ${id}`,
  sent_at: AT,
  photos: [],
  messages: [],
  decision: { state: "sent" },
  updates: [],
  ...over,
});

const requests = async (
  history: MyRequest[],
  {
    select,
    filter = "all",
    may_report = true,
    online = true,
    fill = "report",
    focusReport,
  }: {
    select?: string;
    filter?: "all" | "unread";
    may_report?: boolean;
    online?: boolean;
    fill?: FilledButton | null;
    focusReport?: boolean;
  } = {},
) => {
  const store = createMyRequests({
    read: async () => ({
      kind: "ok",
      value: { site_id: site.id, may_report, requests: history },
    }),
    marks: webRequestReadMarks(memoryStore(), "https://hum.test", ME),
  });
  await store.refresh();
  store.setFilter(filter);
  if (select) store.select(select);
  const state = store.current();
  store.close();
  return renderToStaticMarkup(
    createElement(RequestsView, {
      state,
      filled: fill,
      focusReport,
      context: { ...context, online },
      onFilter: () => {},
      onSelect: () => {},
      onRefresh: () => {},
      onReport: () => {},
    }),
  );
};

describe("My shift", () => {
  const working = order("working", { status: "in_progress" });

  it("groups the rows, and each heading counts the rows under it", () => {
    const html = shift(
      worksOf([
        order("low", { priority: 4, scheduled_start_time: "09:30" }),
        order("high", { priority: 2 }),
        order("held", { status: "on_hold" }),
        working,
      ]),
    );
    assert.deepEqual(groupsOf(html), [
      { label: "In progress", count: 1, titles: ["Job working"] },
      { label: "To do", count: 2, titles: ["Job high", "Job low"] },
      { label: "On hold", count: 1, titles: ["Job held"] },
    ]);
    assert.match(html, /My shift<span class="home-count">4</);
    assert.match(html, /WO-low<\/span>.*?09:30/);
  });

  it("fills the chosen row and puts its details beside the list", () => {
    const html = shift(worksOf([working, order("next")]), { job: "next" });
    assert.equal(html.split('aria-current="true"').length - 1, 1);
    assert.match(html, /aria-current="true"[^>]*>.*?Job next/);
    assert.match(cardOf(html, "Job next"), /About next/);
  });

  it("goes dark only while the person's own timer runs on the chosen job", () => {
    const mine = shift(
      worksOf([working], { working: loaded(working, [timing("working", ME)]) }),
    );
    assert.ok(isDark(cardOf(mine, "Job working")));
    assert.equal(darkCards(mine), 1);

    const others: [string, string][] = [
      [
        "started, timer stopped",
        shift(worksOf([working], { working: loaded(working) })),
      ],
      [
        "a mate's timer",
        shift(
          worksOf([working], {
            working: loaded(working, [timing("working", MATE)]),
          }),
        ),
      ],
      ["not read yet", shift(worksOf([working]))],
      [
        "another job chosen",
        shift(
          worksOf([working, order("next")], {
            working: loaded(working, [timing("working", ME)]),
            next: loaded(order("next")),
          }),
          { job: "next" },
        ),
      ],
    ];
    for (const [why, html] of others) assert.equal(darkCards(html), 0, why);
  });

  it("puts Time type before Stop timer, and Open work order last", () => {
    const html = shift(
      worksOf([working], { working: loaded(working, [timing("working", ME)]) }),
    );
    assert.match(
      cardOf(html, "Job working"),
      /Time type.*Stop timer.*hum-btn hum-btn--secondary">Open work order<\/button>/,
    );
    assert.deepEqual(filled(html), ["Stop timer"]);
  });

  it("offers Start timer in a white panel, on another job too", () => {
    const html = shift(
      worksOf([working, order("next")], {
        working: loaded(working, [timing("working", ME)]),
        next: loaded(order("next")),
      }),
      { job: "next" },
    );
    assert.deepEqual(filled(html), ["Start timer"]);
  });
});

describe("a guest's assigned work", () => {
  const guest = (
    works: ReturnType<typeof worksOf>,
    job: string | null = null,
  ) =>
    renderToStaticMarkup(
      createElement(GuestWork, {
        personId: ME,
        works,
        visit: { job },
        context,
      }),
    );
  const orders = [
    order("done", { status: "complete" }),
    order("held", { status: "on_hold" }),
    order("next"),
    order("working", { status: "in_progress" }),
    order("elsewhere", { lead_id: MATE }),
  ];

  it("groups it by where it stands, with the first job's details beside it", () => {
    const html = guest(worksOf(orders));
    assert.deepEqual(groupsOf(html), [
      { label: "In progress", count: 1, titles: ["Job working"] },
      { label: "To do", count: 1, titles: ["Job next"] },
      { label: "On hold", count: 1, titles: ["Job held"] },
      { label: "Complete", count: 1, titles: ["Job done"] },
    ]);
    assert.match(html, /Your assigned work<span class="home-count">4</);
    assert.match(cardOf(html, "Job working"), /About working.*Open work order/);
    assert.doesNotMatch(html, /elsewhere/);
  });

  it("comes back to the job they left, and gains no timer or filled button", () => {
    const html = guest(worksOf(orders), "held");
    assert.match(cardOf(html, "Job held"), /On hold.*About held/);
    assert.doesNotMatch(html, /Start timer|Stop timer/);
    assert.deepEqual(filled(html), []);
    assert.equal(darkCards(html), 0);
  });

  it("says so in one line when nothing is assigned", () => {
    const html = guest(worksOf([]));
    assert.match(html, /No work is assigned to you\./);
    assert.equal(html.split("<section").length - 1, 1);
  });
});

describe("a crew's Home", () => {
  const lead = holding("Technician", "Supervisor");

  it("shows the dark card only while the person's own timer runs", () => {
    const running = crew(lead, {
      kind: "active",
      order_id: "active",
      since: "2026-12-22T14:15:00.000Z",
    });
    const card = cardOf(running, "My work");
    assert.ok(isDark(card));
    assert.equal(darkCards(running), 1);
    assert.match(card, /Job active.*Sample filler.*Timer running.*45 min/);
    assert.match(card, /<button[^>]*hum-btn--secondary">Open<\/button>/);

    const white: [MyWork, RegExp][] = [
      [
        { kind: "active", order_id: "active", since: null },
        /Started, timer stopped/,
      ],
      [{ kind: "next", order_id: "active" }, /Up next/],
      [{ kind: "idle" }, /You have no active job\./],
    ];
    for (const [mine, words] of white) {
      const html = crew(lead, mine);
      assert.equal(darkCards(html), 0, mine.kind);
      assert.match(cardOf(html, "My work"), words);
    }
  });

  it("fills the first Review and outlines the rest, with who did each", () => {
    const html = crew(
      lead,
      null,
      {
        attention: ["first", "second"],
      },
      worksOf([order("first", { lead_id: MATE })]),
    );
    const card = cardOf(html, "Needs your review");
    assert.deepEqual(filled(html), ["Review"]);
    assert.match(
      card,
      /Job first.*class="hum-btn">Review.*Job second.*class="hum-btn hum-btn--secondary">Review/,
    );
  });

  it("stands the crew and what needs someone under the reviews, beside a tall card", () => {
    const placed = (
      crews: number,
      props: Partial<ComponentProps<typeof CrewSections>>,
    ) =>
      [
        ...crew(
          lead,
          null,
          {
            supervised: Array.from({ length: crews }, (_, at) => ({
              id: `crew-${at}`,
              name: `Crew ${at}`,
              members: [],
            })),
          },
          null,
          "review",
          props,
        ).matchAll(/data-span="([a-z]+)".*?<h2[^>]*>([^<]*)|TALL ([^<]*)/g),
      ].map(([, span, title, rows]) => (span ? `${title}: ${span}` : rows));
    const beside = (rows?: number) => `TALL ${rows ?? "own"} rows`;

    assert.deepEqual(placed(1, { beside }), [
      "Needs your review: wide",
      "3 rows",
      "Crew 0: stacked",
      "Needs attention: stacked",
    ]);
    // Only two fit beside it, and one left over takes the row.
    assert.deepEqual(placed(2, { beside }).slice(1), [
      "3 rows",
      "Crew 0: stacked",
      "Crew 1: stacked",
      "Needs attention: full",
    ]);
    assert.deepEqual(placed(3, { beside }).slice(2), [
      "Crew 0: stacked",
      "Crew 1: stacked",
      "Crew 2: half",
      "Needs attention: half",
    ]);
    // Alone, or with the crew first, the crew keeps its own row.
    const own = ["Crew 0: half", "Needs attention: half"];
    assert.deepEqual(placed(1, {}).slice(1), own);
    assert.deepEqual(placed(1, { beside, show: ["crew"] }), own);
    assert.deepEqual(placed(1, { beside, show: ["crew", "reviews"] }), [
      ...own,
      "Needs your review: wide",
      "own rows",
    ]);
  });

  it("gives each person one row, and says unknown in words", () => {
    const html = crew(lead, null, {
      supervised: [
        {
          id: "crew",
          name: "Sample crew",
          members: [
            {
              person_id: "a",
              name: "Sample Worker",
              status: {
                kind: "working",
                order_id: "active",
                since: "2026-12-22T14:15:00.000Z",
              },
              upcoming: ["first", "second"],
              blocked: ["held"],
            },
            {
              person_id: "b",
              name: "Second Person",
              status: { kind: "free" },
              upcoming: [],
              blocked: [],
            },
            {
              person_id: "c",
              name: "Third",
              status: { kind: "unknown" },
              upcoming: [],
              blocked: [],
            },
          ],
        },
      ],
    });
    const card = cardOf(html, "Sample crew");
    const rows = [
      ...card.matchAll(
        /class="home-initials" aria-hidden="true">([^<]*)<\/span><strong>([^<]*)<\/strong><span data-status="[a-z]+">([^<]*)/g,
      ),
    ].map(([, ...row]) => row);
    assert.deepEqual(rows, [
      ["SW", "Sample Worker", "Job active, 45 min"],
      ["SP", "Second Person", "Free"],
      ["T", "Third", "Status unavailable"],
    ]);
    assert.match(card, /2 next · 1 blocked/);
    assert.deepEqual(groupsOf(card), [
      { label: "Upcoming jobs", count: 2, titles: ["Job first", "Job second"] },
      { label: "Blocked jobs", count: 1, titles: ["Job held"] },
    ]);
  });
});

describe("my requests", () => {
  const approved = request("approved", {
    decision: {
      state: "approved",
      decided_at: AT,
      work_order_status: "in_progress",
    },
    updates: ["approved"],
  });
  const rejected = request("rejected", {
    decision: { state: "rejected", decided_at: AT, reason: "On a dimmer." },
    updates: ["rejected"],
    messages: [{ id: "m1", body: "We looked.", sent_at: AT, edited: false }],
  });
  const rowsOf = (html: string) =>
    [
      ...html.matchAll(/<button type="button" class="home-row".*?<\/button>/g),
    ].map(([row]) => row);

  it("shows the request's words, then the place, the day and the status in words", async () => {
    const rows = rowsOf(await requests([request("sent"), approved, rejected]));
    assert.equal(rows.length, 3);
    for (const [row, state] of [
      [rows[0], "sent"],
      [rows[1], "approved"],
      [rows[2], "rejected"],
    ] as const) {
      assert.ok(row);
      assert.match(
        row,
        new RegExp(
          `<strong>Report ${state}</strong><span class="home-row-facts"><span>Case Packer</span><span>[^<]*22 Dec[^<]*</span><span class="home-inline"><svg.*?</svg>${requestsCopy.states[state]}</span>`,
        ),
      );
    }
    assert.doesNotMatch(rows[0] ?? "", /New update/);
    assert.match(rows[1] ?? "", /<b class="home-new">New update<\/b>/);
  });

  it("keeps All and Unread in the panel's header", async () => {
    const card = cardOf(
      await requests([approved, request("sent")]),
      "My requests",
    );
    const head = card.slice(0, card.indexOf("home-rows"));
    assert.match(head, /All.*Unread.*Report a problem<\/button><\/div><\/div>/);
    assert.equal(
      rowsOf(await requests([approved, request("sent")], { filter: "unread" }))
        .length,
      1,
    );
  });

  it("opens the chosen request beside the list, with all it had", async () => {
    const html = await requests([approved, rejected], { select: "rejected" });
    assert.equal(html.split('aria-current="true"').length - 1, 1);
    assert.match(html, /aria-current="true"[^>]*>.*?Report rejected/);
    assert.match(
      cardOf(html, "Case Packer"),
      /AST-0004.*Report rejected.*On a dimmer\..*We looked\..*hum-btn hum-btn--secondary">Still happening/,
    );
    assert.equal(darkCards(html), 0);
  });

  it("offers no report where the site doesn't let them send one", async () => {
    const html = await requests([approved], {
      select: "approved",
      may_report: false,
    });
    assert.deepEqual(filled(html), []);
    assert.doesNotMatch(html, /Report a problem|hum-btn--secondary/);
  });

  it("gives focus to Report a problem only on the way back from a report", async () => {
    const opened = await requests([request("sent")]);
    assert.doesNotMatch(opened, /autofocus/i);
    const back = await requests([request("sent")], { focusReport: true });
    assert.match(
      back,
      /<button[^>]*autofocus[^>]*>(?:(?!<\/button>).)*Report a problem/i,
    );
  });

  it("says so in one line when there are none", async () => {
    assert.equal(
      (await requests([])).split('class="home-quiet"').length - 1,
      1,
    );
    assert.deepEqual(rowsOf(await requests([])), []);
  });
});

describe("the one filled button", () => {
  const working = order("working", { status: "in_progress" });
  const waiting = order("waiting");
  const read = (job: WorkOrder, time: WorkOrderTime[] = []) =>
    worksOf([job], { [job.id]: loaded(job, time) });
  const timed = read(working, [timing("working", ME)]);
  const mine: MyWork = {
    kind: "active",
    order_id: "active",
    since: "2026-12-22T14:15:00.000Z",
  };
  const REVIEWS = { attention: ["held", "first", "second"] };
  const noList: FirstWeekState = {
    list: null,
    counted: null,
    readAt: null,
    failed: false,
    reading: false,
    saving: false,
    expected: null,
    staying: false,
    asked: 0,
  };
  const step: FirstWeekState = { ...noList, list: firstWeek() };

  interface Shown {
    customizing?: boolean;
    online?: boolean;
    week?: FirstWeekState;
    works?: ReturnType<typeof worksOf>;
    job?: string | null;
    /** Null until they are read. */
    categories?: typeof CATEGORIES | null;
    crew?: Parameters<typeof crewRead>[1];
  }
  /**
   * This person's Home as its parts draw it: with something waiting in every
   * section, unless told otherwise. The page asks for the same button.
   */
  const homeOf = async (
    session: Session,
    {
      customizing = false,
      online = true,
      week = noList,
      works = timed,
      job = null,
      categories = CATEGORIES,
      crew: crewData = REVIEWS,
    }: Shown = {},
  ) => {
    const sections = homeSections(session);
    if (sections[0] === "guest")
      return renderToStaticMarkup(
        createElement(GuestWork, {
          personId: ME,
          works,
          visit: { job },
          context,
        }),
      );
    if (sections[0] === "requests")
      return requests([request("sent")], { select: "sent" });
    const { state } = crewRead(mine, crewData);
    const fill = filledButton(
      homeButtons({
        session,
        sections,
        jobs: homeJobsOf(shiftInput(works, session, job)),
        categories,
        crew: crewHomeView({
          session,
          monitor: state,
          surface: "web",
          now: NOW,
        }),
        opens: true,
        firstWeekStep: firstWeekStepShown(week, SITE),
      }),
      customizing,
    );
    return [
      renderToStaticMarkup(
        createElement(FirstWeekPanel, {
          home: {
            store: createFirstWeekStore({
              api: {} as never,
              kept: memoryStore(),
              personId: ME,
            }),
            onGo: () => {},
            onOpenSource: () => {},
            onHidden: () => {},
            onNotSaved: () => {},
          },
          state: week,
          filled: fill,
          visit: { firstWeek: null, firstWeekAsked: 0 } as never,
          context: { ...context, online, siteId: SITE },
        }),
      ),
      sections.includes("my_shift")
        ? shift(works, {
            session,
            job,
            online,
            categories: categories ?? [],
            fill,
          })
        : "",
      sections.includes("crew")
        ? crew(session, mine, crewData, null, fill)
        : "",
      sections.includes("requests")
        ? await requests([request("sent")], { select: "sent", fill })
        : "",
    ].join("");
  };
  const filledFor = async (session: Session, shown?: Shown) =>
    filled(await homeOf(session, shown));

  const homes: [Role[], string[]][] = [
    [["Requester"], ["Report a problem"]],
    [["Technician"], ["Stop timer"]],
    [["Team lead"], []],
    [["Supervisor"], ["Review"]],
    [["Planner"], []],
    [["Storekeeper"], []],
    [["Manager"], []],
    [["Viewer"], []],
    [["Admin"], []],
    [["Viewer", "Requester"], []],
    [["Manager", "Requester"], []],
    [["Technician", "Requester"], ["Stop timer"]],
    [["Technician", "Manager"], ["Stop timer"]],
    [["Technician", "Storekeeper", "Requester"], ["Stop timer"]],
    [["Technician", "Supervisor"], ["Review"]],
    [["Supervisor", "Planner", "Requester"], ["Review"]],
    [
      ["Manager", "Supervisor", "Technician", "Planner", "Storekeeper"],
      ["Review"],
    ],
  ];
  for (const [held, expected] of homes)
    it(`${held.join(" and ")}: ${expected.join() || "none"}`, async () => {
      const session = holding(...held);
      assert.deepEqual(await filledFor(session), expected);
      if (homeSections(session)[0] !== "requests")
        assert.deepEqual(await filledFor(session, { customizing: true }), []);
    });

  const steps = ["data", "labels", "people", "pms", "close", "report"] as const;
  /** The panel in each state it has, and the next step's button in it. */
  const weeks: Record<string, [Partial<FirstWeekState>, string | null]> = {
    "no list": [{}, null],
    "a next step": [{ list: firstWeek() }, "Import"],
    "a later next step": [
      { list: firstWeek({ done: ["data"], skipped: ["labels"] }) },
      "Invite people",
    ],
    "the next step unknown": [{ list: firstWeek({ unknown: ["data"] }) }, null],
    "only skipped steps left": [
      { list: firstWeek({ done: ["data"], skipped: steps.slice(1) }) },
      null,
    ],
    finished: [{ list: firstWeek({ done: steps }), staying: true }, null],
    hidden: [{ list: firstWeek({ hidden: true }) }, null],
    loading: [{ expected: SITE }, null],
    failed: [{ expected: SITE, failed: true }, null],
  };
  const quiet: Shown = { works: worksOf([]), crew: {} };
  const people: [Role[], string[]][] = [
    [["Technician"], ["Stop timer"]],
    [["Supervisor"], ["Review"]],
    [["Viewer"], []],
    [["Admin"], []],
    [["Admin", "Technician"], ["Stop timer"]],
    [["Admin", "Supervisor"], ["Review"]],
    [["Admin", "Technician", "Supervisor"], ["Review"]],
  ];
  for (const [held, before] of people)
    for (const [name, [state, next]] of Object.entries(weeks))
      it(`${held.join(" and ")}, first week list: ${name}`, async () => {
        const week = { ...noList, ...state };
        const session = holding(...held);
        const own = next ? [next] : [];
        // With something to time or review, and with nothing.
        for (const [shown, expected] of [
          [{}, before.length > 0 ? before : own],
          [quiet, own],
        ] as const) {
          const home = { ...shown, week };
          assert.deepEqual(await filledFor(session, home), expected);
          const customized = { ...home, customizing: true };
          assert.deepEqual(await filledFor(session, customized), []);
        }
      });

  describe("Admin and Technician, with a next step", () => {
    const held = order("held", { status: "on_hold" });
    const both = worksOf([working, waiting], {
      working: loaded(working, [timing("working", ME)]),
    });
    const refused = { error: "unreachable" } as never;
    const cases: Record<string, [Shown, string]> = {
      "Start timer": [{ works: read(waiting) }, "Start timer"],
      "Stop timer": [{ works: timed }, "Stop timer"],
      "Start timer, off without a connection": [
        { works: read(waiting), online: false },
        "Start timer",
      ],
      "Stop timer, off without a connection": [
        { works: timed, online: false },
        "Stop timer",
      ],
      "an empty shift": [{ works: worksOf([]) }, "Import"],
      "a chosen work order on hold, which has no timer": [
        { works: read(held) },
        "Import",
      ],
      "a shift that couldn't be read": [
        {
          works: {
            ...timed,
            list: { kind: "failed", failure: refused } as never,
          },
        },
        "Import",
      ],
      "a chosen work order that couldn't be read": [
        {
          works: worksOf([working], {
            working: { kind: "failed", failure: refused, tried: AT } as never,
          }),
        },
        "Import",
      ],
      "a running timer and no time types to stop it with": [
        { works: timed, categories: [] },
        "Import",
      ],
    };
    for (const [name, [shown, expected]] of Object.entries(cases))
      it(`with ${name}: ${expected}`, async () => {
        assert.deepEqual(
          await filledFor(holding("Admin", "Technician"), {
            ...shown,
            week: step,
          }),
          [expected],
        );
      });

    const unread: Record<string, Shown> = {
      "the shift": {
        works: { ...timed, list: { kind: "loading" } as never },
      },
      "the chosen work order": { works: both, job: "waiting" },
      "the time types a running timer stops with": {
        works: timed,
        categories: null,
      },
    };
    for (const [name, shown] of Object.entries(unread))
      it(`fills nothing until ${name} is read, so no fill moves`, async () => {
        const html = await homeOf(holding("Admin", "Technician"), {
          ...shown,
          week: step,
        });
        assert.deepEqual(filled(html), []);
        assert.match(html, /hum-btn--secondary">Import</);
      });
  });

  describe("Admin and Supervisor, with a next step", () => {
    const cases: Record<string, [Shown["crew"], string[]]> = {
      "a review waiting": [REVIEWS, ["Review"]],
      "nothing to review": [{}, ["Import"]],
      "something that needs attention but no review": [
        { attention: ["held"] },
        ["Import"],
      ],
      "a crew that couldn't be read": ["failed", ["Import"]],
      "a crew read too long ago to show": ["expired", ["Import"]],
      "a crew still being read": ["loading", []],
    };
    for (const roles of [
      ["Admin", "Supervisor"],
      // Their Home has the crew and no `My shift`, so it has no timer to press.
      ["Admin", "Supervisor", "Technician"],
    ] as const)
      for (const [name, [data, expected]] of Object.entries(cases))
        it(`${roles.join(" and ")} with ${name}: ${expected.join() || "none yet"}`, async () => {
          const html = await homeOf(holding(...roles), {
            crew: data,
            week: step,
          });
          assert.deepEqual(filled(html), expected);
          assert.doesNotMatch(html, /Start timer|Stop timer/);
        });
  });

  it("always outlines Add an asset, beside a filled Import and an outlined one", async () => {
    for (const shown of [quiet, {}]) {
      const html = await homeOf(holding("Admin", "Technician"), {
        ...shown,
        week: step,
      });
      assert.match(html, /hum-btn hum-btn--secondary">Add an asset</);
    }
  });

  it("fills Review where someone may open the work order, and nothing in its place", () => {
    const session = holding("Admin", "Supervisor");
    const { state } = crewRead(mine, REVIEWS);
    const buttons = (opens: boolean) =>
      homeButtons({
        session,
        sections: homeSections(session),
        jobs: { state: "hidden" },
        categories: null,
        crew: crewHomeView({
          session,
          monitor: state,
          surface: "web",
          now: NOW,
        }),
        opens,
        firstWeekStep: false,
      });
    assert.equal(filledButton(buttons(true), false), "review");
    assert.equal(filledButton(buttons(false), false), null);
    const html = crew(session, mine, REVIEWS, null, "review", {
      context: { ...context, openOrder: undefined },
    });
    assert.deepEqual(filled(html), []);
  });

  it("a guest has none", async () => {
    assert.deepEqual(
      await filledFor({
        ...holding("Technician"),
        guest: { ends_on: "2026-12-31" },
      }),
      [],
    );
  });

  it("covers every role that ships", () => {
    const alone = homes.flatMap(([held]) => (held.length === 1 ? held : []));
    assert.deepEqual([...alone].sort(), [...roles].sort());
  });

  it("leaves Save as the page's only other one, while customizing", () => {
    const literal = (file: string) =>
      [
        ...readFileSync(new URL(`home/${file}`, src), "utf8").matchAll(
          /className="hum-btn"[\s\S]*?<\/button>/g,
        ),
      ].map(([button]) => button);
    const [save, ...more] = literal("HomePage.tsx");
    assert.match(save ?? "", /web\.home\.edit\.save/);
    assert.deepEqual(more, []);
    for (const file of [
      "FirstWeek.tsx",
      "HomeBacklog.tsx",
      "HomeBar.tsx",
      "HomeDuties.tsx",
      "HomeInsight.tsx",
      "HomeParts.tsx",
      "HomePins.tsx",
      "HomeRequests.tsx",
      "HomeRow.tsx",
      "HomeWork.tsx",
    ])
      assert.deepEqual(literal(file), [], file);
  });
});

describe("customizing", () => {
  const page = readFileSync(new URL("home/HomePage.tsx", src), "utf8");
  const bar = page.match(
    /<div className="home-edit-bar">[\s\S]*?<div className="home-body">/,
  )?.[0];

  it("keeps its buttons in a bar over the page, with the hint said once", () => {
    for (const name of ["reset", "leave", "discard", "save"])
      assert.match(bar ?? "", new RegExp(`web\\.home\\.edit\\.${name}"`));
    assert.equal(page.split('t("web.home.edit.hint")').length, 2);
    assert.match(bar ?? "", /web\.home\.edit\.hint/);
  });

  it("still offers the way out of full screen", () => {
    assert.match(bar ?? "", /\{presenting \? presentButton : null\}/);
    assert.match(page, /document\.fullscreenEnabled \? presentButton : null/);
  });
});

describe("open work at this site", () => {
  const draw = (
    orders: WorkOrder[],
    { job = null, opens = true }: { job?: string | null; opens?: boolean } = {},
  ) =>
    renderToStaticMarkup(
      createElement(SiteWork, {
        monitor: { follow: () => {}, retry: async () => {} },
        state: {
          following: { assigned_work: { follows: true } },
          widgets: {
            assigned_work: {
              value: { as_of: AT, data: { scope: "site", orders } },
              failure: null,
              refreshing: false,
              stale: false,
              expired: false,
            },
          },
        },
        visit: { job },
        context: { ...context, openOrder: opens ? () => {} : undefined },
      } as unknown as Parameters<typeof SiteWork>[0]),
    );
  const orders = [
    order("a", { status: "on_hold" }),
    order("b"),
    order("c", { status: "on_hold" }),
  ];

  it("groups every work order by status, with counts that match its rows", () => {
    const html = draw(orders);
    assert.deepEqual(groupsOf(html), [
      { label: "On hold", count: 2, titles: ["Job a", "Job c"] },
      { label: "Scheduled", count: 1, titles: ["Job b"] },
    ]);
    assert.match(cardOf(html, "Open work at this site"), /home-count">3</);
  });

  it("shows the chosen work order beside the list, else the first", () => {
    for (const [job, title] of [
      [null, "Job a"],
      ["b", "Job b"],
      ["gone", "Job a"],
    ] as const) {
      const html = draw(orders, { job });
      assert.equal(html.split('aria-current="true"').length - 1, 1);
      assert.match(cardOf(html, title), /Open work order/);
    }
  });

  it("fills no button and has no dark card", () => {
    const html = draw(orders);
    assert.deepEqual(filled(html), []);
    assert.equal(darkCards(html), 0);
  });

  it("offers no way in to someone who can't open work orders", () => {
    assert.doesNotMatch(draw(orders, { opens: false }), /Open work order/);
  });

  it("says there is no open work, with nothing beside it", () => {
    const html = draw([]);
    assert.match(html, /No open work\./);
    assert.equal(html.split('class="home-card"').length - 1, 1);
  });
});
