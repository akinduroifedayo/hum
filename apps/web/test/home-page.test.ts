import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogOrder,
  type CrewHomeData,
  type CrewOrder,
  createMonitor,
  crewHomeView,
  currentSite,
  type HomeLayout,
  type HomeLayoutContent,
  type HomeLayoutDraft,
  type MonitorState,
  type MyWork,
  openingBacklogView,
  plainHomeDesign,
  type Role,
  type SaveHomeLayout,
  type Session,
  sampleSession,
  withRole,
} from "@hum/session";
import ts from "typescript";
import { dragHome, edgeScroll } from "../src/home/home-drag.ts";
import {
  createHomeEditor,
  type HomeEditorApi,
} from "../src/home/home-editor.ts";
import {
  agedBacklog,
  ageRows,
  dropOnHome,
  homeDuties,
  homeSections,
  listedBacklog,
  type OwnJob,
  ownJobOf,
  splitBacklog,
} from "../src/home/home-model.ts";
import { codeOf } from "../src/work-orders-model.ts";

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
const { default: PmColumns } = await import("../src/home/PmColumns.tsx");
const { AgeRows, BacklogAges, PmFigure } = await import(
  "../src/home/HomeBacklog.tsx"
);
const { HomeDutyGroups } = await import("../src/home/HomeParts.tsx");
const { CrewSections } = await import("../src/home/HomeWork.tsx");
const { ReportViews } = await import("../src/reports/ReportViews.tsx");

const NOW = new Date("2026-12-21T15:00:00.000Z");
const ZONE = "America/Chicago";

const order = (id: string, priority: 1 | 2 | 3 | 4): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [],
  assigned: [],
});
const began = (id: string, target_from: string) => ({ id, target_from });

const holding = (...held: Role[]): Session => ({
  ...sampleSession,
  rolesAt: { ...sampleSession.rolesAt, D02: held },
});

describe("the sections a role gets", () => {
  const cases: [Role, string[]][] = [
    ["Requester", ["requests"]],
    ["Technician", ["my_shift"]],
    ["Team lead", ["crew"]],
    ["Supervisor", ["crew", "pm", "backlog"]],
    ["Planner", ["planner", "pm", "backlog"]],
    ["Storekeeper", ["shortages"]],
    ["Manager", ["site"]],
    ["Viewer", ["site", "site_work"]],
    ["Admin", ["admin"]],
  ];
  for (const [role, sections] of cases)
    it(`gives a ${role} their own`, () => {
      assert.deepEqual(homeSections(withRole(sampleSession, role)), sections);
    });

  it("joins the sections of two roles without repeating one", () => {
    assert.deepEqual(homeSections(holding("Planner", "Supervisor")), [
      "crew",
      "planner",
      "pm",
      "backlog",
    ]);
    assert.deepEqual(homeSections(holding("Manager", "Planner")), [
      "planner",
      "site",
    ]);
  });

  it("gives nothing to someone with no role at the site", () => {
    assert.deepEqual(homeSections(holding()), []);
  });

  it("orders every duty once, the week and stores after the crew", () => {
    const sections = homeSections(
      holding("Manager", "Supervisor", "Technician", "Planner", "Storekeeper"),
    );
    const order = (job: OwnJob) =>
      homeDuties(sections, job).map((duty) =>
        duty.id === "crew" ? duty.show.join("+") : duty.id,
      );
    const rest = ["planner", "shortages", "reviews"];
    assert.deepEqual(order("running"), ["my_work+crew", "site", ...rest]);
    assert.deepEqual(order("waiting"), ["my_work", "site", "crew", ...rest]);
    assert.deepEqual(order(null), ["site", "crew", ...rest]);
  });

  it("keeps a Technician's shift first beside another duty", () => {
    assert.deepEqual(
      homeDuties(homeSections(holding("Technician", "Manager")), null),
      [{ id: "my_shift" }, { id: "site" }],
    );
  });
});

describe("personal requests on Home", () => {
  it("preserves the dedicated Requester Home and adds one history to mixed Home", () => {
    assert.deepEqual(homeSections(holding("Requester")), ["requests"]);
    assert.deepEqual(homeSections(holding("Viewer", "Requester")), [
      "site",
      "site_work",
      "requests",
    ]);
    assert.deepEqual(homeSections(holding("Admin", "Requester")), [
      "admin",
      "requests",
    ]);

    const home = readFileSync(new URL("home/HomePage.tsx", src), "utf8");
    assert.match(home, /first === "requests" \? \(\s*<RequestsHome/);
    assert.match(
      home,
      /has\("requests"\) \? \(\s*<RequestsHome\s+api=\{requestsApi\}\s+marks=\{marks\}/,
    );
  });

  it("excludes guests and a Requester role held only at another site", () => {
    const viewer = holding("Viewer");
    assert.deepEqual(
      homeSections({
        ...viewer,
        rolesAt: { ...viewer.rolesAt, T01: ["Requester"] },
      }),
      ["site", "site_work"],
    );
    assert.deepEqual(
      homeSections({
        ...holding("Requester"),
        guest: { ends_on: "2026-12-31" },
      }),
      ["guest"],
    );
  });
});

describe("Supervisor crew evidence", () => {
  const job = (id: string, over: Partial<CrewOrder> = {}): CrewOrder => ({
    id,
    code: `WO-${id}`,
    title: `Job ${id}`,
    status: "scheduled",
    priority: 3,
    finish_by: NOW.toISOString(),
    scheduled_day: "2026-12-21",
    scheduled_start_time: null,
    asset: "Fixture device",
    location: "Fixture line",
    hold: null,
    unmet: [],
    ...over,
  });

  interface Given {
    mine?: MyWork | null;
    unread?: boolean;
  }
  const crewProps = (
    session: Session,
    { mine = null, unread = false }: Given,
  ) => {
    const filters = openingBacklogView.filters;
    const noRead = async () => ({ kind: "failed", reason: "failed" }) as const;
    const monitor = createMonitor({
      reads: { widget: noRead, pin: noRead },
      filters,
    });
    const initial = monitor.current();
    monitor.close();
    const siteId = currentSite(session).id;
    const data: CrewHomeData = {
      today: "2026-12-21",
      mine,
      led: [],
      attention: [],
      supervised: [
        {
          id: "crew",
          name: "Fixture crew",
          members: [
            {
              person_id: "member",
              name: "Sample worker",
              status: {
                kind: "working",
                order_id: "active",
                since: "2026-12-21T14:15:00.000Z",
              },
              upcoming: ["upcoming", "hidden"],
              blocked: ["blocked", "hidden"],
            },
            {
              person_id: "unknown",
              name: "Sample unknown",
              status: { kind: "unknown" },
              upcoming: [],
              blocked: [],
            },
          ],
        },
      ],
      orders: [
        job("active", { status: "in_progress" }),
        job("upcoming"),
        job("blocked", {
          status: "on_hold",
          hold: {
            reason: "Waiting for a fitting",
            since: "2026-12-21T14:15:00.000Z",
          },
        }),
      ],
    };
    const value = { site_id: siteId, as_of: NOW.toISOString(), filters, data };
    const state: MonitorState = {
      ...initial,
      widgets: {
        ...initial.widgets,
        crew: { ...initial.widgets.crew, value: unread ? null : value },
      },
    };
    return {
      session,
      monitor,
      state,
      works: null,
      beside: null,
      context: {
        siteId,
        timeZone: ZONE,
        online: true,
        now: NOW,
        openOrder: () => {},
      },
    };
  };
  const render = (session: Session) =>
    renderToStaticMarkup(
      createElement(CrewSections, {
        ...crewProps(session, {}),
        show: ["my_work", "reviews", "crew"],
      }),
    );

  /** Card titles down the page, with the site's measures and Insight stubbed. */
  const cards = (roles: Role[], given: Given) => {
    const session = holding(...roles);
    const props = crewProps(session, given);
    const view = crewHomeView({
      session,
      monitor: props.state,
      surface: "web",
      now: NOW,
    });
    const own = view.state === "ready" ? ownJobOf(view.groups) : null;
    const html = renderToStaticMarkup(
      createElement(
        HomeDutyGroups,
        { insight: createElement("h2", null, "Insight") },
        homeDuties(homeSections(session), own).map((duty) =>
          duty.id === "crew"
            ? createElement(CrewSections, {
                ...props,
                key: duty.show.join(),
                show: duty.show,
              })
            : createElement("h2", { key: duty.id }, duty.id),
        ),
      ),
    );
    return [...html.matchAll(/<h2[^>]*>([^<]*)/g)].map(([, title]) => title);
  };
  const running: MyWork = { kind: "active", order_id: "active", since: null };
  const waiting: MyWork[] = [
    { kind: "next", order_id: "upcoming" },
    { kind: "idle" },
  ];
  const combined: Role[] = ["Manager", "Supervisor", "Technician"];

  it("keeps the crew right under a running job, then the Insight and site measures", () => {
    assert.deepEqual(cards(combined, { mine: running }), [
      "My work",
      "Fixture crew",
      "Needs attention",
      "Insight",
      "site",
      "Needs your review",
    ]);
  });

  it("puts site measures back above the crew when no job is running", () => {
    for (const mine of waiting)
      assert.deepEqual(cards(combined, { mine }), [
        "My work",
        "Insight",
        "site",
        "Fixture crew",
        "Needs attention",
        "Needs your review",
      ]);
    assert.deepEqual(cards(["Manager", "Supervisor"], {}), [
      "site",
      "Insight",
      "Fixture crew",
      "Needs attention",
      "Needs your review",
    ]);
  });

  it("moves a Supervisor's reviews below the crew only while a job runs", () => {
    const roles: Role[] = ["Supervisor", "Technician"];
    assert.deepEqual(cards(roles, { mine: running }), [
      "My work",
      "Fixture crew",
      "Needs attention",
      "Needs your review",
      "Insight",
    ]);
    for (const mine of waiting)
      assert.deepEqual(cards(roles, { mine }), [
        "My work",
        "Needs your review",
        "Fixture crew",
        "Needs attention",
        "Insight",
      ]);
  });

  it("shows one crew card while the crew loads", () => {
    assert.deepEqual(cards(combined, { unread: true }), [
      "site",
      "Insight",
      "Crew",
    ]);
  });

  it("expands permitted evidence for Supervisor alone or alongside another role", () => {
    for (const session of [
      holding("Supervisor"),
      holding("Supervisor", "Requester"),
    ]) {
      const html = render(session);
      const evidence = html.match(/<details><summary>(.*?)<\/details>/)?.[1];
      assert.ok(evidence);
      assert.match(evidence, /Sample worker.*Job active.*45 min/);
      assert.match(evidence, /1 next.*1 blocked/);
      assert.match(evidence, /Fixture line.*Upcoming jobs.*Job upcoming/);
      assert.match(
        evidence,
        /Blocked jobs.*Job blocked.*Waiting for a fitting/,
      );
      assert.doesNotMatch(evidence, /WO-hidden|Sample unknown/);
      assert.match(html, /Sample unknown.*Status unavailable/);
    }
  });

  it("withholds supervisor evidence when the current roles have no Supervisor", () => {
    const html = render(holding("Team lead", "Requester"));
    assert.doesNotMatch(html, /Sample worker|Fixture line|Job active/);
  });
});

describe("backlog ages", () => {
  it("counts whole days at the site, and keeps a job with no known start apart", () => {
    const { aged, unknown } = agedBacklog(
      [order("new", 1), order("old", 3), order("lost", 2)],
      [
        // 23:30 on 20 December in Chicago, already the 21st in UTC.
        began("new", "2026-12-21T05:30:00.000Z"),
        began("old", "2026-09-01T15:00:00.000Z"),
      ],
      ZONE,
      NOW,
    );
    assert.deepEqual(
      aged.map((each) => [each.order.id, each.days]),
      [
        ["old", 111],
        ["new", 1],
      ],
    );
    assert.deepEqual(
      unknown.map(({ id }) => id),
      ["lost"],
    );
  });

  /** One job at each day, so every edge between two ages is covered. */
  const edges = () => {
    const days = [0, 7, 8, 14, 15, 30, 31, 400];
    return days.map((each, at) => ({
      order: order(String(each), at % 2 === 0 ? 1 : 3),
      days: each,
    }));
  };

  it("sorts each age into one of four rows, and keeps an empty one", () => {
    const listed = (days: number[]) =>
      ageRows(
        edges().filter((job) => days.includes(job.days)),
        "all",
      ).map(({ age, jobs }) => [age.id, jobs.map((job) => job.days)]);
    assert.deepEqual(listed([0, 7, 8, 14, 15, 30, 31, 400]), [
      ["week", [0, 7]],
      ["fortnight", [8, 14]],
      ["month", [15, 30]],
      ["older", [31, 400]],
    ]);
    assert.deepEqual(listed([400]), [
      ["week", []],
      ["fortnight", []],
      ["month", []],
      ["older", [400]],
    ]);
  });

  it("draws every bar to one scale, which a split keeps", () => {
    const jobs = [
      { order: order("a", 1), days: 1 },
      { order: order("b", 2), days: 2 },
      { order: order("c", 3), days: 3 },
      { order: order("d", 4), days: 4 },
      { order: order("e", 1), days: 40 },
    ];
    const shares = (split: "all" | "high" | "other") =>
      ageRows(jobs, split).map((row) => [row.highShare, row.otherShare]);
    const none = [0, 0];
    assert.deepEqual(shares("all"), [[0.5, 0.5], none, none, [0.25, 0]]);
    assert.deepEqual(shares("high"), [[0.5, 0], none, none, [0.25, 0]]);
    assert.deepEqual(shares("other"), [[0, 0.5], none, none, none]);
    assert.deepEqual(
      ageRows([], "all").map((row) => [row.highShare, row.otherShare]),
      [none, none, none, none],
    );
  });

  it("lists exactly the work orders each count stands for", () => {
    const all = { aged: edges(), unknown: [order("lost", 2)] };
    const counts = { all: 9, high: 5, other: 4 };
    for (const split of ["all", "high", "other"] as const) {
      const rows = ageRows(all.aged, split);
      for (const { age, jobs } of rows)
        assert.deepEqual(listedBacklog(all, split, age.id), jobs);
      const everyJob = listedBacklog(all, split, null);
      assert.equal(everyJob.length, counts[split]);
      // The four rows and the unknown ages add up to the whole list.
      const counted = rows.reduce((sum, { jobs }) => sum + jobs.length, 0);
      const undated = everyJob.filter(({ days }) => days === null).length;
      assert.equal(counted + undated, counts[split]);
      assert.equal(undated, split === "other" ? 0 : 1);
    }
  });

  it("splits priorities 1 and 2 from the rest", () => {
    const orders = [order("a", 1), order("b", 2), order("c", 3)];
    assert.equal(splitBacklog(orders, "all").length, 3);
    assert.equal(splitBacklog(orders, "high").length, 2);
    assert.equal(splitBacklog(orders, "other").length, 1);
  });

  const draw = (
    records: unknown,
    orders: BacklogOrder[] = [order("1", 1), order("2", 3)],
    limits: Backlog["limits"] = { count: null, hours: null },
  ) => {
    const backlog: Backlog = {
      state: "available",
      site_id: "site-1",
      as_of: NOW.toISOString(),
      definition: "Definition words.",
      orders,
      limits,
    };
    return renderToStaticMarkup(
      createElement(BacklogAges, {
        backlog,
        change: null,
        records,
        context: {
          siteId: "site-1",
          timeZone: ZONE,
          online: true,
          now: NOW,
          openOrder: undefined,
        },
        onReport: undefined,
        onAsk: undefined,
      }),
    );
  };

  /** Each age row's name, count, and whether it is the chosen one. */
  const ages = (html: string) => {
    const [list = ""] = /<ul class="home-ages"[\s\S]*?<\/ul>/.exec(html) ?? [];
    return [...list.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(
      ([, attributes = "", body = ""]) => [
        /home-age-name">([^<]*)/.exec(body)?.[1],
        /<strong>([^<]*)/.exec(body)?.[1],
        attributes.includes("aria-current"),
      ],
    );
  };

  it("gives each age a button with its exact count, and lists the oldest first", () => {
    const html = draw([
      began("1", "2026-12-20T15:00:00.000Z"),
      began("2", "2026-08-01T15:00:00.000Z"),
    ]);
    assert.deepEqual(ages(html), [
      ["Up to 7 days", "1", false],
      ["8 to 14 days", "0", false],
      ["15 to 30 days", "0", false],
      ["Over 30 days", "1", false],
    ]);
    assert.match(html, /All 2[\s\S]*High 1[\s\S]*Other 1/);
    assert.match(html, /Priority 1 and 2[\s\S]*Priority 3 and 4/);
    assert.match(html, /<h3>Oldest work orders<\/h3>[\s\S]*Job 2[\s\S]*Job 1/);
  });

  it("opens an age from its row, and closes it on a second press", () => {
    const pressed: unknown[] = [];
    const press = (chosen: "older" | null) => {
      const list = AgeRows({
        rows: ageRows(edges(), "all"),
        chosen,
        onChoose: (age) => pressed.push(age),
      }) as unknown as {
        props: {
          children: {
            props: { children: { props: Record<string, unknown> } };
          }[];
        };
      };
      const buttons = list.props.children.map((row) => row.props.children);
      for (const { props } of buttons) (props.onClick as () => void)();
      return buttons.map(({ props }) => props["aria-current"]);
    };
    assert.deepEqual(press(null), [undefined, undefined, undefined, undefined]);
    assert.deepEqual(press("older"), [undefined, undefined, undefined, "true"]);
    assert.deepEqual(pressed, [
      "week",
      "fortnight",
      "month",
      "older",
      "week",
      "fortnight",
      "month",
      null,
    ]);
  });

  it("names a listed job still waiting for its code", () => {
    const html = draw(
      [began("1", "2026-12-20T15:00:00.000Z")],
      [{ ...order("1", 1), code: null }],
    );
    assert.ok(html.includes(codeOf({ code: null })));
    assert.doesNotMatch(html, /null|undefined/);
  });

  it("counts a job whose age isn't known in no row, and says so", () => {
    const html = draw([began("1", "2026-12-20T15:00:00.000Z")]);
    assert.deepEqual(
      ages(html).map(([, count]) => count),
      ["1", "0", "0", "0"],
    );
    assert.match(html, /1 work order has no known age/);
  });

  it("guesses no age while work orders are unread", () => {
    const html = draw(null);
    assert.match(html, /Ages show once work orders load\./);
    assert.deepEqual(ages(html), []);
    assert.match(html, /Job 1/);
  });

  const limitLines = (html: string) =>
    [...html.matchAll(/<p class="home-limit"([^>]*)>(.*?)<\/p>/g)].map(
      ([, attributes = "", body = ""]) => [
        /data-tone="(\w+)"/.exec(attributes)?.[1] ?? null,
        /<span aria-hidden="true">(.*?)<\/span>/.exec(body)?.[1],
        /<span class="sr-only sr-spoken">(.*?)<\/span>/.exec(body)?.[1]?.trim(),
      ],
    );

  it("says No target set for each measure without a limit, even when empty", () => {
    const unset = [
      [null, "Work orders · No target set", "Work orders, No target set"],
      [null, "Labour hours · No target set", "Labour hours, No target set"],
    ];
    assert.deepEqual(limitLines(draw([])), unset);
    assert.deepEqual(limitLines(draw([], [])), unset);
    assert.deepEqual(
      limitLines(draw([], undefined, { count: 1, hours: null })),
      [
        [
          "amber",
          "Work orders · target at most 1 · Over target",
          "Work orders, target at most 1, Over target",
        ],
        [null, "Labour hours · No target set", "Labour hours, No target set"],
      ],
    );
  });

  it("counts missing estimates beside hours it can't judge", () => {
    const html = draw(
      [],
      [order("1", 1), { ...order("2", 3), estimated_hours: null }],
      { count: null, hours: 10 },
    );
    assert.match(html, /Labour hours: 1\.0 h · 1 missing estimate</);
    assert.deepEqual(limitLines(html), [
      [null, "Work orders · No target set", "Work orders, No target set"],
      [
        null,
        "Labour hours · target at most 10.0 h · No data",
        "Labour hours, target at most 10.0 h, No data",
      ],
    ]);
    assert.doesNotMatch(draw([]), /missing estimate/);
  });
});

describe("the PM compliance target on Home", () => {
  const drawPm = (site: object, scope?: "subset") =>
    renderToStaticMarkup(
      createElement(PmFigure, {
        answer: {
          scope,
          site: {
            due: 12,
            left_out: 2,
            rate: 75,
            counts: { on_time: 9 },
            target: null,
            state: "no_target_set",
            ...site,
          },
        },
      }),
    );
  const nothingDue = { due: 0, rate: null, counts: { on_time: 0 } };

  it("says No target set with or without PMs due, and keeps the counts", () => {
    const shown = drawPm({});
    assert.match(shown, /75%[\s\S]*No target set/);
    assert.match(shown, /75%[\s\S]*9 of 12 on time[\s\S]*No target set/);
    const empty = drawPm(nothingDue);
    assert.match(empty, /No PMs were due\.[\s\S]*No target set/);
    for (const html of [shown, empty]) {
      assert.match(html, /2 PMs are left out of this figure\./);
      assert.doesNotMatch(html, /data-tone/);
    }
  });

  it("shows a set target without judging it when nothing was due", () => {
    const html = drawPm({ ...nothingDue, target: 95, state: "no_data" });
    assert.match(html, /No PMs were due\.[\s\S]*Target at least 95%/);
    assert.doesNotMatch(html, /data-tone|Meets|Below|No target set/);
  });

  it("judges a reading against its target", () => {
    assert.match(
      drawPm({ target: 95, state: "below_target" }),
      /data-tone="amber"[\s\S]*Below the site target of 95%/,
    );
    assert.match(
      drawPm({ target: 70, state: "on_target" }),
      /data-tone="clear"[\s\S]*Meets the site target of 70%/,
    );
  });

  it("explains why part of the site has no target or state", () => {
    for (const site of [{}, nothingDue]) {
      const html = drawPm(site, "subset");
      assert.equal(html.match(/Targets apply to the whole site/g)?.length, 1);
      assert.doesNotMatch(html, /No target set|Target at least|data-tone/);
    }
  });
});

describe("the PM compliance periods on Home", () => {
  /** One-day periods from 1 July, each `[on time, due]`. */
  const days = (...counts: [number, number][]) =>
    counts.map(([on_time, due], at) => {
      const day = `2026-07-${String(at + 1).padStart(2, "0")}`;
      return { from: day, to: day, on_time, due };
    });
  const draw = (periods: object[] | undefined, today = "2026-07-20") =>
    renderToStaticMarkup(
      createElement(PmFigure, {
        answer: {
          range: { today },
          periods,
          site: {
            due: 21,
            left_out: 0,
            rate: 86,
            counts: { on_time: 18 },
            target: 90,
            state: "below_target",
          },
        },
      }),
    );
  const list = (html: string) =>
    [...html.slice(html.indexOf("<tbody>")).matchAll(/<tr>(.*?)<\/tr>/g)].map(
      ([, row = ""]) =>
        [...row.matchAll(/<t[hd]\b[^>]*>(.*?)<\/t[hd]>/g)].map(
          ([, cell]) => cell,
        ),
    );
  /** The columns, or the room kept for them while their file loads. */
  const drawn = (html: string) => /min-height:160px|"pmc-plot"/.test(html);
  const six = days([4, 5], [3, 3], [0, 0], [2, 4], [1, 2], [6, 7]);

  it("goes from the rate to the count, the target, the columns and the list", () => {
    const html = draw(six);
    assert.match(
      html,
      /86%[\s\S]*18 of 21 on time[\s\S]*Below the site target of 90%[\s\S]*(min-height:160px|"pmc-plot")[\s\S]*<table/,
    );
    assert.doesNotMatch(html, /Each tile|home-tiles/);
  });

  it("lists every drawn period's exact figures, newest first", () => {
    assert.deepEqual(list(draw(six)), [
      ["6 Jul", "6 of 7", "86%"],
      ["5 Jul", "1 of 2", "50%"],
      ["4 Jul", "2 of 4", "50%"],
      ["3 Jul", "None due"],
      ["2 Jul", "3 of 3", "100%"],
      ["1 Jul", "4 of 5", "80%"],
    ]);
  });

  it("keeps only the list for four periods with a PM due", () => {
    const html = draw(days([4, 5], [0, 0], [3, 3], [2, 4], [0, 0], [0, 2]));
    assert.equal(drawn(html), false);
    assert.deepEqual(
      list(html).map(([period]) => period),
      ["6 Jul", "4 Jul", "3 Jul", "1 Jul"],
    );
  });

  it("shows the figures alone when the periods can't be read", () => {
    for (const periods of [undefined, []]) {
      const html = draw(periods);
      assert.match(html, /86%[\s\S]*18 of 21 on time/);
      assert.equal(drawn(html), false);
      assert.doesNotMatch(html, /<table/);
    }
  });

  it("says so far only on a period that includes today", () => {
    const today = draw(six, "2026-07-06");
    assert.equal(list(today)[0]?.[0], "6 Jul so far");
    assert.doesNotMatch(list(today).slice(1).join(), /so far/);
    assert.doesNotMatch(draw(six), /so far/);
    const week = { from: "2026-06-29", to: "2026-07-05", on_time: 1, due: 2 };
    assert.match(list(draw([week]))[0]?.[0] ?? "", />29 Jun–5 Jul</);
  });

  it("draws the columns 160px high with Reports' own chart", () => {
    const html = renderToStaticMarkup(
      createElement(PmColumns, { periods: six, unfinished: true }),
    );
    assert.match(html, /class="pmc-plot" style="--plot-height:160px"/);
    assert.match(
      html,
      /data-series="on_time"[\s\S]*On time[\s\S]*data-series="missed"[\s\S]*Not on time/,
    );
    assert.match(
      html,
      /<span>1 Jul<\/span><span>4 Jul<\/span><span>6 Jul so far<\/span>/,
    );
  });
});

describe("Reports opened from Home", () => {
  it("keeps all three reports, and offers Home only when it opened them", () => {
    const views = (onHome?: () => void) =>
      renderToStaticMarkup(
        createElement(ReportViews, {
          view: "overview",
          onView: () => {},
          onHome,
        }),
      );
    for (const html of [views(), views(() => {})])
      assert.match(html, /Overview[\s\S]*PM compliance[\s\S]*Backlog/);
    assert.match(
      views(() => {}),
      /Back to Home/,
    );
    assert.doesNotMatch(views(), /Back to Home/);
  });
});

const content = (...ids: string[]): HomeLayoutContent => ({
  placements: ids.map((pin_id) => ({ pin_id, size: "medium" })),
  design: plainHomeDesign,
});
const idsOf = ({ placements }: HomeLayoutContent) =>
  placements.map(({ pin_id }) => pin_id);

describe("dropping a widget", () => {
  it("takes the target's place and section, and ignores one not on Home", () => {
    const start: HomeLayoutContent = {
      ...content("a", "b", "c"),
      design: {
        ...plainHomeDesign,
        widgets: [
          { pin_id: "a", title: null, color: "teal", section_id: "s-1" },
        ],
      },
    };
    const moved = dropOnHome(start, "c", "a");
    assert.deepEqual(idsOf(moved), ["c", "a", "b"]);
    assert.equal(
      moved.design.widgets.find(({ pin_id }) => pin_id === "c")?.section_id,
      "s-1",
    );
    assert.equal(dropOnHome(start, "gone", "a"), start);
    assert.equal(dropOnHome(start, "a", "a"), start);
  });

  it("follows a widget dragged across others, there and back", () => {
    const start = content("a", "b", "c");
    const after = (...over: string[]) =>
      idsOf(dragHome(start, { id: "a", over }));
    assert.deepEqual(after(), ["a", "b", "c"]);
    assert.deepEqual(after("b"), ["b", "a", "c"]);
    assert.deepEqual(after("b", "c"), ["b", "c", "a"]);
    assert.deepEqual(after("b", "c", "b"), ["a", "b", "c"]);
  });

  it("scrolls the page only near its edges, and faster closer to them", () => {
    const sheet = { top: 100, bottom: 900 };
    const at = (y: number) => edgeScroll(y, sheet, 10);
    assert.equal(at(500), 0);
    assert.ok(at(120) < at(150) && at(150) < 0);
    assert.ok(at(880) > at(850) && at(850) > 0);
    assert.equal(at(2000), at(900));
  });
});

describe("customizing Home", () => {
  const pins = [{ id: "a" }, { id: "b" }];

  /** A server keeping one layout, its draft and one revision for both. */
  function server() {
    let revision = 1;
    let saved = content("a", "b");
    let draft: HomeLayoutContent | null = null;
    const failing = new Map<string, "no_connection" | "not_allowed">();
    const calls: string[] = [];
    const place = { surface: "web", layout_id: null, to_add: [] } as const;
    const layout = (): HomeLayout => ({
      ...place,
      to_add: [],
      ...saved,
      revision,
      inherited: false,
      has_draft: draft !== null,
    });
    const drafted = (): HomeLayoutDraft => ({
      ...place,
      to_add: [],
      ...(draft ?? saved),
      revision,
    });
    const answer = <T>(name: string, over: number | null, work: () => T) => {
      calls.push(name);
      const error = failing.get(name);
      if (error) return { ok: false as const, error: { error } };
      if (over !== null && over !== revision)
        return {
          ok: false as const,
          error: { error: "home_layout_changed" as const },
        };
      if (over !== null) revision += 1;
      return { ok: true as const, value: work() };
    };
    const wanted = (body: SaveHomeLayout): HomeLayoutContent => ({
      placements: body.placements,
      design: body.design ?? saved.design,
    });
    const api = {
      read: async () => answer("read", null, layout),
      draft: async () => answer("draft", null, drafted),
      saveDraft: async (_site: string, body: SaveHomeLayout) =>
        answer("saveDraft", body.revision, () => {
          draft = wanted(body);
          return drafted();
        }),
      save: async (_site: string, body: SaveHomeLayout) =>
        answer("save", body.revision, () => {
          saved = wanted(body);
          draft = null;
          return layout();
        }),
      discardDraft: async (_site: string, over: number) =>
        answer("discardDraft", over, () => {
          draft = null;
          return layout();
        }),
    } as unknown as HomeEditorApi;
    return {
      api,
      calls,
      failing,
      saved: () => idsOf(saved),
      draft: () => draft && idsOf(draft),
      elsewhere: () => {
        revision += 1;
      },
    };
  }
  const settle = () => new Promise((done) => setImmediate(done));
  const open = async () => {
    const home = server();
    const editor = createHomeEditor({
      api: home.api,
      site: "site-1",
      layoutId: null,
    });
    await editor.load();
    editor.start(pins);
    return { home, editor };
  };
  const swap = (now: HomeLayoutContent) => dropOnHome(now, "b", "a");

  it("keeps Home as saved while previewing, then saves the preview", async () => {
    const { home, editor } = await open();
    editor.change(swap);
    await settle();
    assert.deepEqual(home.draft(), ["b", "a"]);
    assert.deepEqual(home.saved(), ["a", "b"]);
    assert.equal(await editor.save(), true);
    assert.deepEqual(home.saved(), ["b", "a"]);
    assert.equal(editor.current().editing, null);
  });

  it("sends quick changes in turn and saves the last one", async () => {
    const { home, editor } = await open();
    editor.change(swap);
    editor.change((now) => dropOnHome(now, "a", "b"));
    editor.change(swap);
    assert.equal(await editor.save(), true);
    assert.deepEqual(home.saved(), ["b", "a"]);
    assert.equal(editor.current().problem, null);
  });

  it("discards the draft and leaves Home alone", async () => {
    const { home, editor } = await open();
    editor.change(swap);
    await settle();
    assert.equal(await editor.discard(), true);
    assert.equal(home.draft(), null);
    assert.deepEqual(home.saved(), ["a", "b"]);
    assert.equal(editor.current().editing, null);
  });

  it("says when a discard failed and keeps the preview", async () => {
    const { home, editor } = await open();
    editor.change(swap);
    await settle();
    home.failing.set("discardDraft", "no_connection");
    assert.equal(await editor.discard(), false);
    assert.equal(editor.current().problem, "discard");
    assert.notEqual(editor.current().editing, null);
  });

  it("resumes the draft left last time, with widgets pinned since", async () => {
    const { editor } = await open();
    editor.change(swap);
    await settle();
    editor.leave();
    assert.equal(editor.current().editing, null);
    assert.equal(editor.current().layout?.has_draft, true);
    await editor.resume([...pins, { id: "c" }]);
    const { editing } = editor.current();
    assert.deepEqual(editing && idsOf(editing), ["b", "a", "c"]);
  });

  it("overwrites nothing when Home changed elsewhere", async () => {
    const { home, editor } = await open();
    home.elsewhere();
    editor.change(swap);
    await settle();
    assert.equal(editor.current().problem, "changed");
    assert.equal(await editor.save(), false);
    assert.equal(home.calls.includes("save"), false);
    await editor.load();
    assert.equal(editor.current().problem, null);
  });

  it("keeps the preview when a save fails, so it can be tried again", async () => {
    const { home, editor } = await open();
    editor.change(swap);
    await settle();
    home.failing.set("save", "no_connection");
    assert.equal(await editor.save(), false);
    assert.equal(editor.current().problem, "save");
    home.failing.clear();
    assert.equal(await editor.save(), true);
    assert.deepEqual(home.saved(), ["b", "a"]);
  });

  it("drops everything once access ends", async () => {
    const { home, editor } = await open();
    home.failing.set("saveDraft", "not_allowed");
    editor.change(swap);
    await settle();
    const { lost, layout, editing } = editor.current();
    assert.deepEqual([lost, layout, editing], [true, null, null]);
  });
});
