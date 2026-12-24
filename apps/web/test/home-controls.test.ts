import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogOrder,
  compareBacklog,
  type HomePinFilters,
  homeReportPinFrom,
  newReportChart,
  openingBacklogView,
  openingPmComplianceView,
  resolveHomeReportPin,
  type Session,
  sampleSession,
  siteDayTime,
  withRole,
} from "@hum/session";
import ts from "typescript";
import type { HomeInsightShown } from "../src/home/home-insight.ts";
import { createHomeVisit } from "../src/home/useHome.ts";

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

const { createElement, Fragment } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { Breakdown, SiteSections } = await import("../src/home/HomeDuties.tsx");
const { FollowFilters, SiteWork } = await import("../src/home/HomeWork.tsx");
const { HomeInsight, HomeWarnings } = await import(
  "../src/home/HomeInsight.tsx"
);
const { Freshness, HomeDutyGroups, WidgetFailed } = await import(
  "../src/home/HomeParts.tsx"
);
const { HomeAccessContext } = await import("../src/home/home-access.ts");
const { BacklogAges } = await import("../src/home/HomeBacklog.tsx");
const { PinCard } = await import("../src/home/HomePins.tsx");
const { ReportNotOpen } = await import("../src/reports/viewer/ReportPage.tsx");

const context = {
  siteId: "site-1",
  timeZone: "America/Chicago",
  online: true,
  now: new Date("2026-12-21T15:00:00.000Z"),
  openOrder: undefined,
};
const slot = {
  value: null,
  failure: null,
  refreshing: false,
  stale: false,
  expired: false,
};

function tickBox(html: string) {
  const boxes = [
    ...html.matchAll(/<label\b[^>]*>(?:(?!<\/label>)[\s\S])*<\/label>/g),
  ]
    .map(([label]) => label)
    .filter((label) => label.includes("Follow Home filters"));
  assert.equal(boxes.length, 1, "one labelled Follow Home filters box");
  const [input = ""] = /<input\b[^>]*>/.exec(boxes[0] ?? "") ?? [];
  assert.match(input, /type="checkbox"/);
  return {
    checked: /\schecked=""/.test(input),
    disabled: /\sdisabled=""/.test(input),
  };
}

const rowsIn = (html: string) =>
  /<ul class="home-rows">.*?<\/ul>/s.exec(html)?.[0] ?? "";

describe("Follow Home filters on site work", () => {
  const props = (follows: boolean, follow: (...args: unknown[]) => void) =>
    ({
      monitor: { follow, retry: async () => {} },
      state: {
        following: { assigned_work: { follows } },
        widgets: { assigned_work: slot },
      },
      visit: { job: null },
      context,
    }) as unknown as Parameters<typeof SiteWork>[0];

  it("shows whether the widget follows Home", () => {
    for (const follows of [true, false])
      assert.deepEqual(
        tickBox(
          renderToStaticMarkup(
            createElement(
              SiteWork,
              props(follows, () => {}),
            ),
          ),
        ),
        { checked: follows, disabled: false },
      );
  });

  it("passes the new choice to the monitor", () => {
    const calls: unknown[][] = [];
    const { monitor } = props(true, (...args) => calls.push(args));
    const { onChange } = FollowFilters({ monitor, follows: true }).props;
    onChange(false);
    onChange(true);
    assert.deepEqual(calls, [
      ["assigned_work", false],
      ["assigned_work", true],
    ]);
  });
});

describe("Follow Home filters on a pinned chart", () => {
  const id = "30000000-0000-4000-8000-000000000001";
  const draw = (follows: boolean, online: boolean) =>
    renderToStaticMarkup(
      createElement(PinCard, {
        widget: {
          pin: {
            id,
            slot: {
              ...slot,
              value: {
                site_id: "site-1",
                as_of: "2026-12-21T15:00:00.000Z",
                filters: {},
                data: {
                  widget: {
                    id,
                    revision: 1,
                    chart: {
                      ...newReportChart(id, "cost_total"),
                      title: "Line 3 cost",
                    },
                    home: follows ? ["location"] : [],
                  },
                  home: {},
                  result: null,
                },
              },
            },
          },
          size: "medium",
          title: null,
          color: "iris",
        },
        monitor: { retry: async () => {}, retryPin: async () => {} },
        context: { ...context, online },
      }),
    );

  it("shows the pin's choice and locks it while offline", () => {
    for (const follows of [true, false])
      for (const online of [true, false])
        assert.deepEqual(tickBox(draw(follows, online)), {
          checked: follows,
          disabled: !online,
        });
  });
});

describe("the way from a pin to its report", () => {
  const id = "30000000-0000-4000-8000-000000000001";
  const chart = newReportChart(
    "30000000-0000-4000-8000-000000000002",
    "backlog_count",
  );
  const placed = {
    id,
    report_id: "30000000-0000-4000-8000-000000000003",
    chart_id: chart.id,
  };
  const draw = (available: boolean, opens: boolean) =>
    renderToStaticMarkup(
      createElement(PinCard, {
        widget: {
          pin: {
            id,
            slot: {
              ...slot,
              value: {
                site_id: "site-1",
                as_of: "2026-12-21T15:00:00.000Z",
                filters: {},
                data: {
                  report_pin: homeReportPinFrom(
                    placed,
                    available
                      ? {
                          name: "Shift backlog",
                          definition: { charts: [chart] },
                        }
                      : null,
                    {},
                  ),
                  home: {},
                  result: null,
                },
              },
            },
          },
          size: "small",
          title: null,
          color: "iris",
        },
        monitor: { retry: async () => {}, retryPin: async () => {} },
        context,
        onOpenReport: opens ? () => {} : undefined,
      }),
    );

  it("shows only for a report open to this person, where Reports is", () => {
    assert.match(draw(true, true), /Open in Reports/);
    assert.doesNotMatch(draw(false, true), /Open in Reports/);
    assert.doesNotMatch(draw(true, false), /Open in Reports/);
  });
});

describe("a saved backlog view on Home", () => {
  const id = "30000000-0000-4000-8000-000000000001";
  const order = {
    id: "wo-1",
    code: "WO-0001",
    title: "Replace belt",
    status: "approved",
    priority: 2,
    scheduled_day: null,
    scheduled_shift_id: null,
    estimated_hours: 1,
    planned_headcount: 1,
    labour_hours_override: null,
    asset: null,
    locations: [],
    assigned: [],
  };
  const draw = (size: "small" | "medium", openOrder?: () => void) =>
    renderToStaticMarkup(
      createElement(PinCard, {
        widget: {
          pin: {
            id,
            slot: {
              ...slot,
              value: {
                site_id: "site-1",
                as_of: "2026-12-21T15:00:00.000Z",
                filters: {},
                data: {
                  home: {},
                  pin: {
                    id,
                    kind: "backlog",
                    view_id: "30000000-0000-4000-8000-000000000004",
                    link: "linked",
                    state: "available",
                    name: "Line 3 backlog",
                    settings: openingBacklogView,
                  },
                  compliance: null,
                  backlog: {
                    state: "available",
                    site_id: "site-1",
                    as_of: "2026-12-21T15:00:00.000Z",
                    definition: "Definition words.",
                    orders: [order],
                    limits: { count: null, hours: null },
                  },
                },
              },
            },
          },
          size,
          title: null,
          color: "iris",
        },
        monitor: { retry: async () => {}, retryPin: async () => {} },
        context: { ...context, openOrder },
      }),
    );

  it("opens a work order from its row only for someone who can", () => {
    const rows = rowsIn(draw("medium", () => {}));
    assert.match(
      rows,
      /<button type="button" class="home-row">.*<strong>Replace belt<\/strong>.*WO-0001.*P2.*home-chevron/,
    );
    const plain = rowsIn(draw("medium"));
    assert.match(plain, /<div class="home-row">.*Replace belt/);
    assert.doesNotMatch(plain, /<button|home-chevron/);
  });

  it("keeps the rows out of the small size", () => {
    assert.doesNotMatch(
      draw("small", () => {}),
      /home-rows|Replace belt/,
    );
  });
});

describe("the target on a pinned card", () => {
  const id = "30000000-0000-4000-8000-000000000001";
  const draw = (data: object) =>
    renderToStaticMarkup(
      createElement(PinCard, {
        widget: {
          pin: {
            id,
            slot: {
              ...slot,
              value: {
                site_id: "site-1",
                as_of: "2026-12-21T15:00:00.000Z",
                filters: {},
                data: { home: {}, ...data },
              },
            },
          },
          size: "small",
          title: null,
          color: "iris",
        },
        monitor: { retry: async () => {}, retryPin: async () => {} },
        context,
      }),
    );

  it("explains a filtered PM compliance pin once, even with nothing due", () => {
    const html = draw({
      pin: {
        id,
        kind: "pm_compliance",
        view_id: "30000000-0000-4000-8000-000000000004",
        link: "linked",
        state: "available",
        name: "Day crew PMs",
        settings: openingPmComplianceView,
      },
      backlog: null,
      compliance: {
        scope: "subset",
        site: {
          due: 0,
          left_out: 0,
          rate: null,
          counts: { on_time: 0 },
          target: null,
          state: "no_target_set",
        },
      },
    });
    assert.match(html, /No PMs were due\./);
    assert.equal(html.match(/Targets apply to the whole site/g)?.length, 1);
    assert.doesNotMatch(html, /No target set/);
  });

  const oneAsset: HomePinFilters = {
    asset: { from: "own", value: "30000000-0000-4000-8000-000000000005" },
  };
  const downtime = (target?: object, filters: HomePinFilters = {}) => {
    const chart = newReportChart(
      "30000000-0000-4000-8000-000000000002",
      "downtime",
    );
    const report_pin = homeReportPinFrom(
      {
        id,
        report_id: "30000000-0000-4000-8000-000000000003",
        chart_id: chart.id,
      },
      { name: "Stops", definition: { charts: [chart] } },
      filters,
    );
    assert.ok(report_pin.state === "available");
    return draw({
      report_pin,
      result: {
        source: "asset_stops",
        chart: resolveHomeReportPin(report_pin, {}),
        reliability: {
          as_of: "2026-12-21T15:00:00.000Z",
          recorded_from: "2026-01-01T00:00:00.000Z",
          period: {
            from: "2026-11-22",
            to: "2026-12-21",
            starts_at: "2026-11-22T06:00:00.000Z",
            ends_at: "2026-12-21T15:00:00.000Z",
            so_far: true,
          },
          calculation: "Downtime",
          events: [],
        },
        ...(target && { target }),
      },
    });
  };
  const limit = {
    direction: "at_most",
    entered: 10,
    applied: 42.9,
    days: 30,
  };

  it("shows a chart's target state, and nothing when none was sent", () => {
    assert.match(downtime({ state: "no_target_set" }), /No target set/);
    const unread = downtime({ ...limit, state: "no_data" });
    assert.match(unread, /Target at most 42\.9 h for these 30 days/);
    assert.doesNotMatch(unread, /data-tone|On target|Off target/);
    assert.match(
      downtime({ ...limit, state: "on_target" }),
      /data-tone="clear"[\s\S]*On target\. Target at most 42\.9 h for these 30 days/,
    );
    const untold = downtime();
    assert.match(untold, /<strong>0 h<\/strong>/);
    assert.doesNotMatch(untold, /Targets? (at|apply)|No target set/);
  });

  it("names one covered day, and no days for a target that isn't scaled", () => {
    assert.match(
      downtime({ ...limit, applied: 1.4, days: 1, state: "on_target" }),
      /On target\. Target at most 1\.4 h for this day/,
    );
    const unscaled = downtime({ ...limit, days: null, state: "on_target" });
    assert.match(unscaled, /On target\. Target at most 42\.9 h</);
  });

  const cost = (amount: string, as: "report_pin" | "widget") => {
    const chart = { ...newReportChart(id, "cost_total"), title: "Site cost" };
    return draw({
      ...(as === "widget"
        ? { widget: { id, revision: 1, chart, home: [] } }
        : {
            report_pin: homeReportPinFrom(
              {
                id,
                report_id: "30000000-0000-4000-8000-000000000003",
                chart_id: chart.id,
              },
              { name: "Costs", definition: { charts: [chart] } },
              {},
            ),
          }),
      result: {
        source: "maintenance_cost",
        chart,
        cost: {
          site_id: "site-1",
          as_of: "2026-12-21T15:00:00.000Z",
          definition: "Cost of maintenance.",
          currency: "USD",
          time_zone: "America/Chicago",
          range: { from: "2026-11-01", to: "2026-11-30", today: "2026-12-21" },
          excludes_labour: false,
          monthly_target: "777",
          postings: [
            {
              id: "30000000-0000-4000-8000-000000000006",
              source: "stock",
              kind: "parts",
              at: "2026-11-18T15:00:00.000Z",
              amount,
              no_cost: false,
              name: "Sample bearing",
              work_order: null,
              assets: [],
              locations: [],
              cost_centre: null,
            },
          ],
        },
      },
    });
  };

  it("gives a scaled cost target its days on report charts and widgets", () => {
    for (const as of ["report_pin", "widget"] as const) {
      assert.match(
        cost("50.00", as),
        /On target\. Target at most [^<]*777[^<]* for these 30 days/,
      );
      assert.match(
        cost("900.00", as),
        /Off target\. Target at most [^<]*777[^<]* for these 30 days/,
      );
    }
  });

  it("keeps the words and icon of two missed charts without amber on either", () => {
    const html = [
      downtime({ ...limit, state: "off_target" }),
      cost("900.00", "report_pin"),
    ].join("");
    assert.equal(
      html.match(/<p class="home-limit"><svg[\s\S]*?<\/svg>Off target\. /g)
        ?.length,
      2,
    );
    assert.doesNotMatch(html, /data-tone="amber"/);
  });

  it("explains a filtered chart's target only when one was sent", () => {
    const told = downtime({ state: "whole_site_only" }, oneAsset);
    const untold = downtime(undefined, oneAsset);
    for (const html of [told, untold]) {
      assert.match(html, /Covers part of the site/);
      assert.doesNotMatch(html, /No target set|Target at|data-tone/);
    }
    assert.equal(told.match(/Targets apply to the whole site/g)?.length, 1);
    assert.doesNotMatch(untold, /Targets apply/);
  });
});

describe("Back to Home on a report", () => {
  const draw = (kind: "gone" | "failed", onHome?: () => void) =>
    renderToStaticMarkup(
      createElement(ReportNotOpen, {
        state: kind === "gone" ? { kind } : { kind, offline: false },
        online: true,
        onHome,
        onBack: () => {},
        onRetry: () => {},
      }),
    );

  it("stays when the report is gone or didn't load, only from Home", () => {
    for (const kind of ["gone", "failed"] as const) {
      assert.match(
        draw(kind, () => {}),
        /Back to Home/,
      );
      assert.doesNotMatch(draw(kind), /Back to Home/);
    }
  });
});

describe("site performance on Home", () => {
  it("replaces the section, and all it holds, when the person, site or role changes", () => {
    const visit = createHomeVisit();
    const keyOf = (session: Session, personId = "person") =>
      SiteSections({
        session,
        personId,
        visit,
        context,
        onApproval: undefined,
      }).key;
    const manager = withRole(sampleSession, "Manager");
    const elsewhere = manager.sites.find(
      ({ code }) => code !== manager.currentSiteCode,
    );
    assert.ok(elsewhere);
    const keys = [
      keyOf(manager),
      keyOf(withRole(sampleSession, "Viewer")),
      keyOf(manager, "someone else"),
      keyOf(
        withRole({ ...manager, currentSiteCode: elsewhere.code }, "Manager"),
      ),
    ];
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(keyOf({ ...manager }), keys[0]);
  });

  it("says when an old breakdown was read and offers its own refresh", () => {
    const as_of = "2026-12-21T14:00:00.000Z";
    const draw = (status: "ready" | "failed") =>
      renderToStaticMarkup(
        createElement(Breakdown, {
          view: {
            measure: "downtime",
            status,
            value: {
              site_id: "site-1",
              as_of,
              range: { from: "2026-11-22", to: "2026-12-21" },
              comparison: { from: "2026-10-23", to: "2026-11-21" },
              measure: "downtime",
              figures: [
                {
                  id: "downtime",
                  state: "read",
                  value: 5,
                  target: { state: "no_target_set" },
                  change: { state: "no_data" },
                  left_out: 0,
                  definition: [],
                  money: null,
                },
              ],
              groups: [],
              jobs: [],
            },
          },
          context,
          onClose: () => {},
          onRetry: () => {},
        }),
      );
    const at = siteDayTime(as_of, context.timeZone);
    assert.ok(draw("ready").includes(`Updated ${at}`));
    const old = draw("failed");
    assert.ok(old.includes(`Couldn’t refresh. Last updated ${at}`));
    assert.match(old, /<button[^>]*aria-label="Refresh [^"]+"/);
  });

  it("says each sentence behind the backlog figures once", () => {
    const shared = "Backlog is approved work that hasn’t started.";
    const figure = (id: string, definition: string[]) => ({
      id,
      state: "read",
      value: 5,
      target: { state: "no_target_set" },
      change: { state: "no_data" },
      left_out: 0,
      definition,
      money: null,
    });
    const draw = (count: string[], hours: string[]) =>
      renderToStaticMarkup(
        createElement(Breakdown, {
          view: {
            measure: "backlog",
            status: "ready",
            value: {
              site_id: "site-1",
              as_of: "2026-12-21T14:00:00.000Z",
              range: { from: "2026-11-22", to: "2026-12-21" },
              comparison: { from: "2026-10-23", to: "2026-11-21" },
              measure: "backlog",
              figures: [
                figure("backlog_count", count),
                figure("backlog_hours", hours),
              ],
              groups: [],
              jobs: [],
            },
          },
          context,
          onClose: () => {},
          onRetry: () => {},
        }),
      );
    assert.equal(draw([shared], [shared]).split(shared).length - 1, 1);
    const both = draw(
      [shared, "At most 10 jobs."],
      [shared, "At most 40 hours."],
    );
    const words = `${shared} At most 10 jobs. At most 40 hours.`;
    assert.ok(
      both.includes(
        `<details class="home-definition"><summary>How this is counted</summary><p>${words}</p></details>`,
      ),
    );
  });
});

describe("refreshing a card by hand", () => {
  interface Drawn {
    props?: { onClick?: () => void; children?: unknown };
  }
  const pressOf = (node: unknown): (() => void) | undefined => {
    if (Array.isArray(node)) {
      for (const each of node) {
        const press = pressOf(each);
        if (press) return press;
      }
      return undefined;
    }
    if (typeof node !== "object" || node === null) return undefined;
    const { props } = node as Drawn;
    return props?.onClick ?? pressOf(props?.children);
  };

  it("reads the card and checks the person's roles again", () => {
    const calls: string[] = [];
    const again = () => {
      calls.push("card");
    };
    const cards = [
      () =>
        Freshness({
          asOf: "2026-12-21T15:00:00.000Z",
          stale: false,
          failed: false,
          refreshing: false,
          timeZone: context.timeZone,
          name: "Crew",
          onRefresh: again,
        }),
      () => WidgetFailed({ online: true, busy: false, onRetry: again }),
    ];
    for (const card of cards) {
      calls.length = 0;
      let press: (() => void) | undefined;
      const Probe = () => {
        const drawn = card();
        press = pressOf(drawn);
        return drawn;
      };
      renderToStaticMarkup(
        createElement(
          HomeAccessContext.Provider,
          {
            value: { refreshed: () => calls.push("roles"), lost: () => {} },
          },
          createElement(Probe),
        ),
      );
      assert.ok(press);
      press();
      assert.deepEqual(calls, ["card", "roles"]);
    }
  });
});

describe("the Insight's work orders", () => {
  const backlog = (as_of: string, orders: BacklogOrder[]): Backlog => ({
    state: "available",
    site_id: "site-1",
    as_of,
    definition: "Definition words.",
    orders,
    limits: { count: null, hours: null },
  });
  const joined: BacklogOrder = {
    id: "wo-1",
    code: "WO-0001",
    title: "Replace belt",
    status: "approved",
    priority: 2,
    scheduled_day: null,
    scheduled_shift_id: null,
    estimated_hours: 1,
    planned_headcount: 1,
    labour_hours_override: null,
    asset: null,
    locations: [],
    assigned: [],
  };
  const before = backlog("2026-12-15T15:00:00.000Z", []);
  const after = backlog("2026-12-22T15:00:00.000Z", [joined]);
  const change = compareBacklog(before, after);
  const read = {
    ...slot,
    value: {
      site_id: "site-1",
      as_of: "2026-12-22T15:20:00.000Z",
      filters: openingBacklogView.filters,
      data: {
        before,
        after,
        insight: { ai: true, hidden: false, offered: true },
      },
    },
  };
  const card = (insight: HomeInsightShown, openOrder?: () => void) =>
    createElement(HomeInsight, {
      insight,
      monitor: { reread: async () => {} },
      offset: () => 0,
      context: { ...context, openOrder },
      onJobs: () => {},
      onRefresh: () => {},
      onSettled: () => {},
      onReport: () => {},
      onAsk: undefined,
    });
  const observation = (open: boolean) =>
    card(
      open ? { kind: "open", change, jobs: read } : { kind: "closed", change },
    );
  const draw = (open: boolean) => renderToStaticMarkup(observation(open));

  const roles = (insight: ReturnType<typeof observation> | null) =>
    createElement(
      HomeDutyGroups,
      { insight },
      null,
      createElement(
        Fragment,
        null,
        createElement("h2", null, "My work"),
        createElement("h2", null, "Crew attention"),
      ),
      createElement("h2", null, "Site performance"),
      createElement("h2", null, "Stores"),
    );

  it("places one Insight after the complete primary duty and before secondary duties", () => {
    const html = renderToStaticMarkup(roles(observation(true)));
    assert.match(
      html,
      /My work[\s\S]*Crew attention[\s\S]*Replace belt[\s\S]*Site performance[\s\S]*Stores/,
    );
    assert.equal(html.match(/>Replace belt</g)?.length, 1);
  });

  it("leaves duties, required warnings and manual evidence in place without an Insight", () => {
    const current = {
      ...backlog("2026-12-22T15:00:00.000Z", [
        joined,
        { ...joined, id: "wo-2", code: "WO-0002", title: "Check seals" },
      ]),
      limits: { count: 1, hours: null },
    };
    const html = renderToStaticMarkup(
      createElement(
        Fragment,
        null,
        createElement(HomeWarnings, { backlog: current }),
        roles(null),
        createElement(BacklogAges, {
          backlog: current,
          change: null,
          records: null,
          context,
          onReport: () => {},
          onAsk: undefined,
        }),
      ),
    );
    assert.match(
      html,
      /home-warnings[\s\S]*My work[\s\S]*Crew attention[\s\S]*Site performance[\s\S]*Stores[\s\S]*Open in Reports[\s\S]*Replace belt/,
    );
    assert.doesNotMatch(html, /Hide insights|>Dismiss</);
  });

  it("show only while open, with when they were last read", () => {
    const shown = draw(true);
    assert.match(shown, /aria-expanded="true"[\s\S]*Replace belt/);
    assert.ok(
      shown.includes(
        `Updated ${siteDayTime("2026-12-22T15:20:00.000Z", context.timeZone)}`,
      ),
    );
    const shut = draw(false);
    assert.match(shut, /aria-expanded="false"/);
    assert.doesNotMatch(shut, /Replace belt/);
  });

  it("open from their row only for someone who can open work orders", () => {
    const jobs = { kind: "open", change, jobs: read } as const;
    const rows = (openOrder?: () => void) =>
      rowsIn(renderToStaticMarkup(card(jobs, openOrder)));
    assert.match(
      rows(() => {}),
      /<button type="button" class="home-row">.*<strong>Replace belt<\/strong>.*WO-0001.*P2.*home-chevron/,
    );
    assert.match(rows(), /<div class="home-row">.*Replace belt/);
    assert.doesNotMatch(rows(), /<button|home-chevron/);
  });

  it("wait for this person's access to be checked, and say when that fails", () => {
    const waiting = renderToStaticMarkup(
      card({ kind: "open", change, jobs: { ...slot, refreshing: true } }),
    );
    assert.match(waiting, /Loading Backlog changed/);
    assert.doesNotMatch(waiting, /Replace belt/);
    const failed = renderToStaticMarkup(
      card({
        kind: "open",
        change: null,
        jobs: { ...slot, failure: "failed" },
      }),
    );
    assert.match(failed, /This didn’t load[\s\S]*Try again/);
    assert.match(failed, /Hide jobs/);
    assert.doesNotMatch(failed, /Replace belt|Open in Reports|Dismiss/);
  });
});

describe("headings focused from code", () => {
  it("draw Hum's focus ring for keyboard users", () => {
    for (const [file, heading] of [
      ["home/home.css", ".home-head h1:focus-visible"],
      [
        "reports/builder/report-builder.css",
        ".rb-inspector-head h2:focus-visible",
      ],
    ] as const) {
      const css = readFileSync(new URL(file, src), "utf8");
      const at = css.indexOf(heading);
      assert.ok(at >= 0, `${file} styles ${heading}`);
      assert.match(
        css.slice(at, css.indexOf("}", at)),
        /outline: var\(--focus-width\) solid var\(--focus-ring\);/,
      );
    }
  });
});
