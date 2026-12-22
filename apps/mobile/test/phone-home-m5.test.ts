import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Action,
  type Backlog,
  type BacklogChangeAnswer,
  type BacklogOrder,
  type CrewHomeView,
  type CrewOrder,
  type CrewRow,
  can,
  type MonitorPin,
  type MonitorSlot,
  newReportChart,
  openingBacklogView,
  type PmComplianceAnswer,
  type Role,
  type ShortageRow,
  type ShortageView,
  sampleSession,
  type WorkOrder,
  withRole,
} from "@hum/session";
import type { SiteHomeState } from "@hum/session/site-home";
import {
  type ReadSiteFigure,
  SITE_FIGURE_IDS,
  type SiteFigureId,
  type SiteMeasure,
} from "@hum/session/site-performance";
import {
  backlogAges,
  barShare,
  complianceTiles,
  TILES_MAX,
  tileRows,
} from "../src/home/backlog-ages.ts";
import {
  definitionText,
  figureRow,
  leadRow,
  measureRows,
  widgetFace,
} from "../src/home/figures.ts";
import {
  backlogAskDates,
  phoneHomeKey,
  siteRank,
} from "../src/home/phone-home.ts";
import {
  contractsIdlePlate,
  insightPlace,
  type RoleTodayInput,
  roleTodayOf,
} from "../src/home/role-today.ts";
import { blockedText, storeGroups } from "../src/home/stores.ts";

const TZ = "America/Chicago";
const NOW = new Date("2026-12-03T18:00:00.000Z");
const ME = "a0000000-0000-4000-8000-000000000001";

const job = (
  id: string,
  priority: BacklogOrder["priority"] = 3,
): BacklogOrder => ({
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
const backlog = (orders: BacklogOrder[], count: number | null): Backlog => ({
  state: "available",
  site_id: "s1",
  as_of: NOW.toISOString(),
  definition: "Definition words.",
  orders,
  limits: { count, hours: null },
});

describe("work order ages on Home", () => {
  it("counts site days, oldest first, and never calls an unknown age zero", () => {
    const { jobs, unknown } = backlogAges(
      [job("new"), job("old"), job("missing")],
      [
        // 11 pm on 1 December at the site.
        { id: "new", created_at: "2026-12-02T05:00:00.000Z" },
        { id: "old", created_at: "2026-11-03T18:00:00.000Z" },
      ],
      "2026-12-03",
      TZ,
    );
    assert.deepEqual(
      jobs.map(({ id, days }) => [id, days]),
      [
        ["old", 30],
        ["new", 2],
      ],
    );
    assert.equal(unknown, 1);
  });

  it("keeps a bar visible for a job made today", () => {
    assert.ok(barShare(0, 0) > 0);
    assert.ok(barShare(0, 30) > 0);
    assert.equal(barShare(30, 30), 1);
  });
});

describe("PM tiles", () => {
  it("draws one tile per due PM and pads the last row", () => {
    const tiles = complianceTiles(10, 12);
    assert.ok(tiles);
    assert.equal(tiles.filter(Boolean).length, 10);
    const rows = tileRows(tiles, 10);
    assert.deepEqual(
      rows.map(({ cells }) => cells.length),
      [10, 10],
    );
    assert.equal(rows[1]?.cells.filter(({ met }) => met === null).length, 8);
    assert.equal(complianceTiles(1, TILES_MAX + 1), null);
  });
});

function input(roles: Role[], over: Partial<RoleTodayInput> = {}) {
  const shown = {
    ...sampleSession,
    rolesAt: { [sampleSession.currentSiteCode]: roles },
  };
  const waiting = {
    ...job("1", 2),
    site_id: "s1",
    status: "complete",
    status_since: "2026-12-01T08:00:00.000Z",
    created_at: "2026-11-23T18:00:00.000Z",
    lead_id: ME,
    crew_id: null,
    estimated_hours: 1.5,
    readiness: [],
  } as unknown as WorkOrder;
  const given: RoleTodayInput = {
    shown,
    guest: false,
    personId: ME,
    siteName: "Sample Plant",
    timeZone: TZ,
    now: NOW,
    may: (action: Action) => roles.some((role) => can(role, action)),
    sync: { syncedAt: NOW.getTime(), online: true, syncError: false },
    backlog: {
      status: "ok",
      saved: { savedAt: NOW.getTime(), value: backlog([job("1")], 5) },
    },
    workOrders: {
      orders: [waiting],
      schedule: {
        shifts: [],
        crews: [],
        people: [
          { id: ME, name: "Rowan Pike", roles: ["Supervisor"], active: true },
        ],
      },
      crewTime: null,
      flagged: () => null,
      placeName: () => "Filler F-1",
    },
    requests: null,
    ...over,
  };
  return given;
}

/** The groups Home's Insight follows, or null where the panels place it. */
const mainWork = ({ sections, frame }: ReturnType<typeof roleTodayOf>) => {
  const place = insightPlace(sections, frame === "plate");
  return place === null
    ? null
    : sections.slice(0, place).map(({ kind }) => kind);
};

it("puts Home's Insight after each role's main work", () => {
  for (const [roles, after] of [
    [["Planner"], ["week"]],
    [["Planner", "Storekeeper"], ["week"]],
    [
      ["Planner", "Manager"],
      ["backlog", "site"],
    ],
    [["Supervisor"], ["review"]],
    [["Technician", "Planner"], []],
    [["Technician", "Manager"], []],
    [["Team lead", "Storekeeper"], ["blocked"]],
    [["Manager"], ["backlog", "site"]],
    [["Storekeeper"], ["stores"]],
    [["Admin"], ["review"]],
    [["Technician"], null],
    [["Team lead"], null],
    [["Viewer"], null],
  ] as [Role[], string[] | null][])
    assert.deepEqual(mainWork(roleTodayOf(input(roles))), after, roles.join());
});

describe("a Supervisor's Home", () => {
  it("leads with the lifted review, then the measures", () => {
    const today = roleTodayOf(input(["Supervisor"]));
    assert.deepEqual(
      today.sections.map(({ kind }) => kind),
      ["review", "backlog"],
    );
    assert.equal(today.lift, "approval");
    const [review, measure] = today.sections;
    assert.partialDeepStrictEqual(review, {
      kind: "review",
      lifted: true,
      rows: [
        {
          place: "Filler F-1",
          owner: "Rowan Pike",
          priority: 2,
          estimatedHours: 1.5,
        },
      ],
    });
    assert.partialDeepStrictEqual(measure, {
      ages: { jobs: [{ id: "1", days: 10 }], unknown: 0 },
    });
  });

  it("gives the lift to running personal work", () => {
    const today = roleTodayOf(
      input(["Technician", "Supervisor"], { plateInProgress: true }),
    );
    assert.equal(today.lift, "personalWork");
    assert.partialDeepStrictEqual(
      today.sections.find(({ kind }) => kind === "review"),
      { lifted: false },
    );
  });

  it("contracts an idle plate only for a Supervisor with their own work", () => {
    for (const [roles, contracts] of [
      [["Technician", "Supervisor"], true],
      [["Team lead", "Supervisor"], true],
      [["Technician", "Supervisor", "Manager"], true],
      [["Technician"], false],
      [["Team lead"], false],
      [["Technician", "Manager"], false],
      [["Supervisor"], false],
    ] as [Role[], boolean][])
      assert.equal(contractsIdlePlate(input(roles)), contracts, roles.join());
    assert.equal(
      contractsIdlePlate(input(["Technician", "Supervisor"], { guest: true })),
      false,
    );
  });

  it("draws no ages before this phone's first sync", () => {
    const today = roleTodayOf(
      input(["Manager"], {
        sync: { syncedAt: null, online: true, syncError: false },
      }),
    );
    assert.partialDeepStrictEqual(
      today.sections.find(({ kind }) => kind === "backlog"),
      { ages: null },
    );
  });
});

const read = (over: Partial<ReadSiteFigure>): ReadSiteFigure => ({
  id: "downtime",
  state: "read",
  value: 12,
  target: { state: "off_target", applied: 8, entered: 8 },
  change: {
    state: "changed",
    before: 9,
    amount: 3,
    before_left_out: 0,
  },
  left_out: 0,
  definition: [],
  money: null,
  ...over,
});

describe("site measures on Home", () => {
  it("says value, target, state and change, and colors only a current read", () => {
    assert.deepEqual(figureRow(read({}), true), {
      id: "downtime",
      label: "Downtime",
      value: "12 h",
      target: "Target at most 8 h",
      state: "Off target",
      tone: "amber",
      change: "Up from 9 h",
      notes: [],
    });
    const old = figureRow(read({}), false);
    assert.equal(old.state, "Off target");
    assert.equal(old.tone, null);
  });

  it("tells missing history from no change, and no data from zero", () => {
    const change = (given: ReadSiteFigure["change"]) =>
      figureRow(read({ change: given }), true).change;
    const none = change({
      state: "changed",
      before: 12,
      amount: 0,
      before_left_out: 0,
    });
    const missing = change({ state: "missing_history", recorded_from: null });
    assert.notEqual(none, missing);
    assert.equal(figureRow(read({ value: null }), true).value, "No data");
    assert.equal(figureRow(read({ value: 0 }), true).value, "0 h");
  });

  it("keeps a hidden cost target hidden", () => {
    const row = figureRow(
      read({
        id: "cost",
        target: null,
        money: { currency: "USD", excludes_labour: true },
      }),
      true,
    );
    assert.equal(row.target, null);
    assert.equal(row.state, null);
    assert.deepEqual(row.notes, ["Labour cost not included"]);
  });

  it("puts the largest miss first and skips measures shown above", () => {
    const of = (measure: SiteMeasure) => ({ measure, figures: [] });
    const rows = measureRows(
      {
        status: "ready",
        lead: { ...of("downtime"), leading: "downtime" },
        measures: [of("pm_compliance"), of("backlog"), of("cost")],
      },
      ["pm_compliance", "backlog"],
    );
    assert.deepEqual(
      rows.map(({ measure }) => measure),
      ["downtime", "cost"],
    );
  });
});

describe("a Supervisor's crew", () => {
  const ASH = "a0000000-0000-4000-8000-000000000002";
  const crewOrder = (id: string, over: Partial<CrewOrder> = {}): CrewOrder => ({
    id,
    code: `WO-${id}`,
    title: `Job ${id}`,
    status: "scheduled",
    priority: 3,
    finish_by: NOW.toISOString(),
    scheduled_day: "2026-12-04",
    asset: "Filler F-1",
    location: "Line 3",
    scheduled_start_time: "07:30",
    hold: null,
    unmet: [],
    ...over,
  });
  const held = crewOrder("held", {
    status: "on_hold",
    hold: { reason: "Waiting for parts", since: NOW.toISOString() },
  });
  const shared = (runs: string): CrewHomeView => ({
    state: "ready",
    as_of: NOW.toISOString(),
    stale: false,
    failure: null,
    arrangement: "stacked",
    groups: [
      {
        kind: "crew",
        crews: [
          {
            id: "c1",
            name: "Line 3 crew",
            members: [
              {
                person_id: ASH,
                name: "Ash Moreno",
                status: {
                  kind: "working",
                  order: crewOrder(runs),
                  elapsed_ms: 45 * 60_000,
                },
                upcoming: [held, crewOrder("next")],
                blocked: [{ order: held, reasons: ["on_hold"] }],
              },
            ],
          },
        ],
      },
    ],
  });
  const crewed = (
    roles: Role[],
    over: Partial<RoleTodayInput> = {},
    runs = "1",
  ) => {
    const base = input(roles);
    assert.ok(base.workOrders);
    return roleTodayOf({
      ...base,
      workOrders: {
        ...base.workOrders,
        schedule: {
          shifts: [],
          crews: [
            {
              id: "c1",
              site_id: "s1",
              name: "Line 3 crew",
              shift_id: null,
              member_ids: [ME, ASH],
              archived_at: null,
              version: 1,
            },
          ],
          people: [
            { id: ME, name: "Rowan Pike", roles: ["Supervisor"], active: true },
            {
              id: ASH,
              name: "Ash Moreno",
              roles: ["Technician"],
              active: true,
            },
          ],
        },
        crewTime: () => ({
          running: new Map([[ASH, "1"]]),
          unsettled: new Set(),
        }),
      },
      crewWork: shared(runs),
      ...over,
    });
  };
  const ash = (today: ReturnType<typeof roleTodayOf>) => {
    const crew = today.sections.find(({ kind }) => kind === "crew");
    assert.ok(crew?.kind === "crew");
    const member = crew.crews[0]?.members.find(({ id }) => id === ASH);
    assert.ok(member);
    return { crew, member };
  };

  it("sits right under the person's own work, above reviews and measures", () => {
    for (const roles of [
      ["Supervisor"],
      ["Technician", "Supervisor"],
    ] as Role[][])
      assert.deepEqual(
        crewed(roles, { plateInProgress: true }).sections.map(
          ({ kind }) => kind,
        ),
        ["crew", "review", "backlog"],
      );
  });

  it("comes before the Insight, which comes before the measures", () => {
    assert.deepEqual(mainWork(crewed(["Supervisor"])), ["crew", "review"]);
    const working = crewed(["Technician", "Supervisor", "Manager"], {
      plateInProgress: true,
    });
    assert.deepEqual(mainWork(working), ["crew"]);
  });

  it("follows a Manager's plate only while its job is in progress", () => {
    const roles: Role[] = ["Technician", "Supervisor", "Manager"];
    const kinds = (plateInProgress: boolean) =>
      crewed(roles, { plateInProgress }).sections.map(({ kind }) => kind);
    assert.deepEqual(kinds(true), [
      "crew",
      "backlog",
      "site",
      "review",
      "existing",
    ]);
    assert.deepEqual(kinds(false), [
      "backlog",
      "site",
      "crew",
      "review",
      "existing",
    ]);
    assert.deepEqual(mainWork(crewed(roles)), []);
  });

  it("keeps all six measures before an idle crew when none misses", () => {
    const today = crewed(["Technician", "Supervisor", "Manager"], {
      pmCompliance: {
        status: "ok",
        saved: {
          savedAt: NOW.getTime(),
          value: { site: { state: "on_target" } } as PmComplianceAnswer,
        },
      },
      site: { lead: null, lifts: false },
    });
    assert.deepEqual(
      today.sections.map(({ kind }) => kind),
      ["pmCompliance", "backlog", "site", "crew", "review", "existing"],
    );
    assert.partialDeepStrictEqual(today.sections[2], {
      above: ["pm_compliance", "backlog"],
    });
    assert.equal(today.lift, null);
  });

  it("gives a Team lead's blocked jobs the crew's place", () => {
    const kinds = (plateInProgress: boolean) =>
      crewed(["Team lead", "Manager"], { plateInProgress }).sections.map(
        ({ kind }) => kind,
      );
    assert.deepEqual(kinds(true), ["blocked", "backlog", "site", "existing"]);
    assert.deepEqual(kinds(false), ["backlog", "site", "blocked", "existing"]);
  });

  describe("with a Viewer's site group", () => {
    const pmCompliance = (state: string) => ({
      status: "ok" as const,
      saved: {
        savedAt: NOW.getTime(),
        value: { site: { state } } as PmComplianceAnswer,
      },
    });
    const kinds = (roles: Role[], over: Partial<RoleTodayInput> = {}) =>
      crewed(roles, over).sections.map(({ kind }) => kind);

    it("puts every measure before an idle Supervisor's crew and reviews", () => {
      const over = { pmCompliance: pmCompliance("on_target") };
      for (const roles of [
        ["Viewer", "Supervisor"],
        ["Viewer", "Supervisor", "Technician"],
      ] as Role[][])
        assert.deepEqual(
          kinds(roles, over),
          ["pmCompliance", "backlog", "site", "crew", "review"],
          roles.join(),
        );
      assert.deepEqual(
        kinds(["Viewer", "Supervisor", "Technician"], {
          ...over,
          plateInProgress: true,
        }),
        ["crew", "pmCompliance", "backlog", "site", "review"],
      );
    });

    it("gives the lift to a miss, then to a waiting review", () => {
      for (const [state, lift, lifted] of [
        ["below_target", "offTarget", "pmCompliance"],
        ["on_target", "approval", "review"],
      ] as const) {
        const today = crewed(["Viewer", "Supervisor"], {
          pmCompliance: pmCompliance(state),
        });
        assert.equal(today.lift, lift);
        assert.deepEqual(
          today.sections.flatMap((each) =>
            "lifted" in each && each.lifted ? [each.kind] : [],
          ),
          [lifted],
        );
      }
    });

    it("comes before an Admin's reviews, with the Insight after the site", () => {
      const today = crewed(["Viewer", "Admin"]);
      assert.equal(today.frame, "existing");
      assert.deepEqual(
        today.sections.map(({ kind }) => kind),
        ["site", "review"],
      );
      assert.deepEqual(mainWork(today), ["site"]);
      assert.equal(today.lift, "approval");
      assert.deepEqual(kinds(["Viewer", "Admin", "Technician"]), [
        "site",
        "review",
      ]);
    });

    it("comes before a Team lead's blocked jobs only while they're idle", () => {
      for (const [roles, rest] of [
        [["Viewer", "Team lead"], []],
        [["Viewer", "Team lead", "Admin"], ["review"]],
        [["Viewer", "Team lead", "Planner"], ["week"]],
      ] as [Role[], string[]][]) {
        assert.deepEqual(kinds(roles), ["site", "blocked", ...rest]);
        assert.deepEqual(kinds(roles, { plateInProgress: true }), [
          "blocked",
          "site",
          ...rest,
        ]);
      }
    });

    it("counts a company-wide Viewer role like one held at the site", () => {
      const { shown } = input(["Supervisor", "Viewer"]);
      assert.deepEqual(
        kinds(["Supervisor", "Viewer"], {
          shown: { ...shown, companyRole: "Viewer" },
        }),
        ["backlog", "site", "crew", "review"],
      );
    });

    it("withholds a measure whose own read was refused", () => {
      const gone = { status: "gone", saved: null } as const;
      const today = crewed(["Viewer", "Supervisor"], {
        pmCompliance: gone,
        backlog: gone,
      });
      assert.partialDeepStrictEqual(
        today.sections.find(({ kind }) => kind === "site"),
        { above: ["pm_compliance", "backlog"] },
      );
    });

    it("goes for a guest or without the site's records", () => {
      for (const roles of [
        ["Viewer", "Admin"],
        ["Viewer", "Team lead"],
        ["Viewer", "Supervisor", "Technician"],
      ] as Role[][]) {
        assert.deepEqual(kinds(roles, { guest: true }), []);
        assert.deepEqual(kinds(roles, { may: () => false }), []);
      }
    });
  });

  it("puts a Team lead's blocked jobs before an Admin's reviews", () => {
    assert.deepEqual(
      crewed(["Team lead", "Admin"]).sections.map(({ kind }) => kind),
      ["blocked", "review"],
    );
  });

  it("says how long, where, what's stuck and what's next, each job once", () => {
    const { member, crew } = ash(crewed(["Supervisor"]));
    assert.equal(member.startedAt, NOW.getTime() - 45 * 60_000);
    assert.equal(member.place, "Filler F-1 · Line 3");
    assert.deepEqual(
      member.blocked.map(({ id, meta }) => [id, meta]),
      [["held", ["On hold: Waiting for parts", "Filler F-1 · Line 3"]]],
    );
    assert.deepEqual(
      member.upcoming.map(({ id, plannedDay }) => [id, plannedDay]),
      [["next", "Fri 4 Dec"]],
    );
    assert.equal(crew.staleSince, null);
  });

  it("gives no time for a work order the phone doesn't confirm", () => {
    const elsewhere = ash(crewed(["Supervisor"], {}, "other"));
    assert.equal(elsewhere.member.startedAt, null);
    const { member, crew } = ash(
      crewed(["Supervisor"], {
        sync: { syncedAt: NOW.getTime(), online: false, syncError: false },
      }),
    );
    assert.equal(member.status.kind, "unknown");
    assert.deepEqual([member.startedAt, member.place], [null, null]);
    assert.equal(crew.staleSince, NOW.toISOString());
  });

  it("tells unread jobs from none, and drops them all with the permission", () => {
    const failed = ash(
      crewed(["Supervisor"], {
        crewWork: { state: "failed", failure: "failed" },
      }),
    );
    assert.equal(failed.crew.detailState, "failed");
    assert.deepEqual(failed.member.blocked, []);
    const refused = crewed(["Supervisor"], { may: () => false });
    assert.doesNotMatch(JSON.stringify(refused), /Job held|Filler|Ash/);
  });
});

describe("a Manager's one ranking", () => {
  const below = {
    status: "ok" as const,
    saved: {
      savedAt: NOW.getTime(),
      value: { site: { state: "below_target" } } as PmComplianceAnswer,
    },
  };
  const over = {
    status: "ok" as const,
    saved: {
      savedAt: NOW.getTime(),
      value: backlog([job("1"), job("2")], 1),
    },
  };
  const ranked = (
    lead: SiteMeasure | null,
    more: Partial<RoleTodayInput> = {},
    roles: Role[] = ["Manager"],
  ) =>
    roleTodayOf(
      input(roles, {
        pmCompliance: below,
        backlog: over,
        site: { lead, lifts: lead !== null },
        ...more,
      }),
    );
  const lifted = (today: ReturnType<typeof roleTodayOf>) =>
    today.sections.flatMap((section) =>
      "lifted" in section && section.lifted ? [section.kind] : [],
    );
  const amber = (today: ReturnType<typeof roleTodayOf>) =>
    today.sections.flatMap((section) =>
      (section.kind === "pmCompliance" && section.tone === "amber") ||
      (section.kind === "backlog" && !section.neutral)
        ? [section.kind]
        : [],
    );

  it("leads with the largest miss, wherever its card comes from", () => {
    for (const [lead, first, ambers] of [
      ["pm_compliance", "pmCompliance", ["pmCompliance"]],
      ["backlog", "backlog", ["backlog"]],
      ["downtime", "siteLead", []],
    ] as const) {
      const today = ranked(lead);
      assert.equal(today.sections[0]?.kind, first);
      assert.equal(today.lift, "offTarget");
      assert.deepEqual(lifted(today), [first]);
      assert.deepEqual(amber(today), ambers);
    }
  });

  it("uses the ranked figure while its dedicated card has no saved answer", () => {
    for (const status of ["loading", "failed"] as const) {
      const empty = { status, saved: null };
      for (const [measure, dedicated, missing] of [
        ["pm_compliance", "pmCompliance", { pmCompliance: empty }],
        ["backlog", "backlog", { backlog: empty }],
      ] as const) {
        const today = ranked(measure, missing);
        assert.deepEqual(today.sections[0], {
          kind: "siteLead",
          measure,
          lifted: true,
        });
        assert.deepEqual(lifted(today), ["siteLead"]);
        assert.deepEqual(amber(today), []);
        assert.ok(!today.sections.some(({ kind }) => kind === dedicated));
      }
    }
  });

  it("keeps the dedicated card when it can show a saved answer during refresh", () => {
    for (const [measure, dedicated, refreshing] of [
      [
        "pm_compliance",
        "pmCompliance",
        { pmCompliance: { ...below, status: "loading" } },
      ],
      ["backlog", "backlog", { backlog: { ...over, status: "loading" } }],
    ] as const) {
      const today = ranked(measure, refreshing);
      assert.equal(today.sections[0]?.kind, dedicated);
      assert.ok(!today.sections.some(({ kind }) => kind === "siteLead"));
    }
  });

  it("keeps the fallback neutral under active work or offline", () => {
    const backlog = { status: "loading", saved: null } as const;
    const running = ranked("backlog", { backlog, plateInProgress: true }, [
      "Technician",
      "Manager",
    ]);
    const offline = ranked("backlog", {
      backlog,
      sync: { syncedAt: NOW.getTime(), online: false, syncError: false },
    });
    assert.equal(running.lift, "personalWork");
    assert.equal(offline.lift, null);
    for (const today of [running, offline]) {
      assert.deepEqual(today.sections[0], {
        kind: "siteLead",
        measure: "backlog",
        lifted: false,
      });
      assert.deepEqual(lifted(today), []);
      assert.deepEqual(amber(today), []);
    }
  });

  it("withholds a refused measure even if the previous ranking named it", () => {
    const gone = { status: "gone", saved: null } as const;
    for (const [measure, missing] of [
      ["pm_compliance", { pmCompliance: gone }],
      ["backlog", { backlog: gone }],
    ] as const) {
      const today = ranked(measure, missing);
      assert.ok(!today.sections.some(({ kind }) => kind === "siteLead"));
      const site = today.sections.find(({ kind }) => kind === "site");
      assert.ok(site?.kind === "site" && site.above.includes(measure));
      assert.deepEqual(lifted(today), []);
      assert.deepEqual(amber(today), []);
    }
  });

  it("gives way to active work, keeping the order", () => {
    const today = ranked("backlog", { plateInProgress: true }, [
      "Technician",
      "Manager",
    ]);
    assert.equal(today.lift, "personalWork");
    assert.equal(today.sections[0]?.kind, "backlog");
    assert.deepEqual([lifted(today), amber(today)], [[], []]);
  });

  it("lifts nothing from an old ranking or offline", () => {
    const old = ranked("downtime", {
      site: { lead: "downtime", lifts: false },
    });
    const offline = ranked("downtime", {
      sync: { syncedAt: NOW.getTime(), online: false, syncError: false },
    });
    for (const today of [old, offline]) {
      assert.equal(today.lift, null);
      assert.equal(today.sections[0]?.kind, "siteLead");
      assert.deepEqual(lifted(today), []);
    }
  });

  it("is ignored for someone without the role or the site's records", () => {
    const kinds = (today: ReturnType<typeof roleTodayOf>) =>
      today.sections.map(({ kind }) => kind);
    assert.ok(!kinds(ranked("cost", {}, ["Supervisor"])).includes("siteLead"));
    assert.deepEqual(kinds(ranked("cost", { may: () => false })), ["existing"]);
  });

  const state = (
    duty: "manager" | "viewer",
    status: SiteHomeState["performance"]["status"],
    missed: SiteFigureId,
  ): SiteHomeState => ({
    duty,
    performance: {
      status,
      value: {
        site_id: "s1",
        as_of: NOW.toISOString(),
        range: { from: "2026-11-04", to: "2026-12-03" },
        comparison: { from: "2026-10-05", to: "2026-11-03" },
        figures: SITE_FIGURE_IDS.map((id) =>
          read({
            id,
            target:
              id === missed
                ? { state: "off_target", applied: 8, entered: 8 }
                : { state: "no_target_set" },
          }),
        ),
      },
    },
    approvals: null,
    breakdown: null,
    returnTo: null,
  });

  it("keeps its lead in place through a refresh, but lifts only a current one", () => {
    assert.deepEqual(siteRank(state("manager", "ready", "backlog_hours")), {
      lead: "backlog",
      lifts: true,
    });
    assert.deepEqual(siteRank(state("manager", "loading", "downtime")), {
      lead: "downtime",
      lifts: false,
    });
    assert.equal(siteRank(state("viewer", "ready", "downtime")), undefined);
    assert.equal(siteRank(state("manager", "lost", "downtime")), undefined);
  });
});

it("colors only the leading figure, and not while something else is lifted", () => {
  const lead = {
    measure: "backlog" as const,
    leading: "backlog_hours" as const,
    figures: [read({ id: "backlog_count" }), read({ id: "backlog_hours" })],
  };
  const view = {
    status: "ready" as const,
    lead,
    measures: [{ measure: "downtime" as const, figures: [read({})] }],
  };
  assert.deepEqual(
    measureRows(view, []).flatMap(({ figures }) =>
      figures.map(({ id, tone, state }) => [id, tone, state]),
    ),
    [
      ["backlog_count", null, "Off target"],
      ["backlog_hours", "amber", "Off target"],
      ["downtime", null, "Off target"],
    ],
  );
  assert.deepEqual(
    leadRow(view, false)?.figures.map(({ tone }) => tone),
    [null, null],
  );
  assert.equal(leadRow({ ...view, lead: null }, true), null);
});

it("says each sentence of a definition once", () => {
  assert.equal(
    definitionText({
      figures: [
        read({ definition: ["Open work.", "At most 5."] }),
        read({ definition: ["Open work.", "At most 9 h."] }),
      ],
    }),
    "Open work. At most 5. At most 9 h.",
  );
});

const slot = (
  data: MonitorPin | null,
  over: Partial<MonitorSlot<MonitorPin>> = {},
): MonitorSlot<MonitorPin> => ({
  value: data && {
    site_id: "s1",
    as_of: NOW.toISOString(),
    filters: openingBacklogView.filters,
    data,
  },
  failure: null,
  refreshing: false,
  stale: false,
  expired: false,
  ...over,
});
const pinned = (count: number): MonitorPin => ({
  pin: {
    id: "pin-1",
    kind: "backlog",
    view_id: "view-1",
    link: "linked",
    state: "available",
    name: "Line backlog",
    settings: openingBacklogView,
  },
  home: {},
  backlog: backlog([job("1"), job("2")], count),
  compliance: null,
});

describe("a pinned widget", () => {
  it("carries its warning, fresh or stale, so no layout can hide it", () => {
    const fresh = widgetFace("pin-1", slot(pinned(1)));
    assert.equal(fresh.state, "shown");
    assert.equal(fresh.name, "Line backlog");
    assert.match(String(fresh.warning), /Over target/);
    const stale = widgetFace("pin-1", slot(pinned(1), { stale: true }));
    assert.match(String(stale.warning), /Over target/);
    assert.ok(stale.lines.every(({ tone }) => tone === null));
    assert.equal(widgetFace("pin-1", slot(pinned(9))).warning, null);
  });

  const chartFace = (
    measure: "downtime" | "cost_total",
    result: object,
    over: Partial<MonitorSlot<MonitorPin>> = {},
  ) => {
    const id = "30000000-0000-4000-8000-000000000001";
    const chart = { ...newReportChart(id, measure), title: "Site chart" };
    const data = {
      widget: { id, revision: 1, chart, home: [] },
      home: {},
      result: { chart, ...result },
    } as unknown as MonitorPin;
    return widgetFace(id, slot(data, over));
  };
  const downtimeResult = (
    state: string,
    days: number | null,
    applied = 42.9,
  ) => ({
    source: "asset_stops",
    reliability: {
      as_of: NOW.toISOString(),
      recorded_from: "2026-01-01T00:00:00.000Z",
      period: {
        from: "2026-11-04",
        to: "2026-12-03",
        starts_at: "2026-11-04T06:00:00.000Z",
        ends_at: NOW.toISOString(),
        so_far: true,
      },
      calculation: "Downtime",
      events: [],
    },
    target: { state, direction: "at_most", entered: 10, applied, days },
  });

  it("keeps a missed chart's words neutral, and a missed Backlog amber", () => {
    const off = downtimeResult("off_target", 30);
    const missed = chartFace("downtime", off);
    assert.deepEqual(
      missed.lines.map(({ tone }) => tone),
      ["neutral"],
    );
    assert.match(String(missed.warning), /Off target$/);
    const stale = chartFace("downtime", off, { stale: true });
    assert.equal(stale.lines[0]?.tone, null);
    const met = chartFace("downtime", downtimeResult("on_target", 30));
    assert.equal(met.lines[0]?.tone, "clear");
    const { lines } = widgetFace("pin-1", slot(pinned(1)));
    assert.ok(lines.some(({ tone }) => tone === "amber"));
  });

  it("says the days a scaled chart target covers, and judges only a reading", () => {
    const line = (measure: "downtime" | "cost_total", result: object) =>
      chartFace(measure, result).lines[0]?.text;
    const downtime = (...given: Parameters<typeof downtimeResult>) =>
      line("downtime", downtimeResult(...given));
    assert.equal(
      downtime("on_target", 30),
      "Target at most 42.9 h for these 30 days · On target",
    );
    assert.equal(
      downtime("no_data", 30),
      "Target at most 42.9 h for these 30 days",
    );
    assert.equal(
      downtime("off_target", 1, 1.4),
      "Target at most 1.4 h for this day · Off target",
    );
    assert.equal(
      downtime("on_target", null),
      "Target at most 42.9 h · On target",
    );
    assert.match(
      String(
        line("cost_total", {
          source: "maintenance_cost",
          cost: {
            site_id: "s1",
            as_of: NOW.toISOString(),
            definition: "Cost of maintenance.",
            currency: "USD",
            time_zone: TZ,
            range: {
              from: "2026-11-01",
              to: "2026-11-30",
              today: "2026-12-03",
            },
            excludes_labour: false,
            monthly_target: "777",
            postings: [],
          },
        }),
      ),
      /^Target at most .*777.* for these 30 days · On target$/,
    );
  });

  it("shows no number while unread, failed, expired or removed", () => {
    const removed: MonitorPin = {
      pin: {
        id: "pin-1",
        kind: "backlog",
        view_id: "view-1",
        link: "linked",
        state: "source_removed",
      },
      home: {},
      backlog: null,
      compliance: null,
    };
    for (const [given, state] of [
      [slot(null), "loading"],
      [slot(null, { failure: "failed" }), "failed"],
      [slot(null, { expired: true }), "expired"],
      [slot(removed), "source_removed"],
    ] as const) {
      const face = widgetFace("pin-1", given);
      assert.equal(face.state, state);
      assert.equal(face.value, null);
    }
  });

  it("uses the layout's own title when it has one", () => {
    assert.equal(
      widgetFace("pin-1", slot(pinned(9)), "Night shift").name,
      "Night shift",
    );
  });
});

describe("a Storekeeper's cards", () => {
  const short: ShortageRow = {
    key: "row-1",
    kind: "stockout",
    part: {
      id: "p1",
      code: "PRT-0001",
      name: "Example seal",
      stock_unit: "ea",
    },
    storeroom: { id: "sr1", name: "Main store" },
    bins: [],
    on_hand: 0,
    available: 0,
    on_order: 0,
    minimum: 2,
    jobs: [],
    jobs_today: 1,
    delivery: { state: "unknown" },
    orders: null,
  };
  const view: ShortageView = {
    stockouts: [short],
    low_stock: [],
    job_short: [],
    affected_jobs: 1,
    kits: [
      {
        work_order_id: "wo-1",
        code: "WO-1",
        title: "Fit seal",
        status: "scheduled",
        scheduled_day: "2026-12-03",
        lines: 2,
        short: 1,
      },
    ],
    orders: null,
    receipts: null,
    empty: false,
  };

  it("puts shortages first and says when a delivery date isn't known", () => {
    const groups = storeGroups(view, () => true);
    assert.deepEqual(
      groups.map(({ id }) => id),
      ["stockouts", "kits"],
    );
    assert.ok(groups[0]?.rows[0]?.facts.includes("On order, no delivery date"));
  });

  it("opens a pick list only while this person may", () => {
    const target = (may: boolean) =>
      storeGroups(view, () => may).at(-1)?.rows[0]?.target;
    assert.deepEqual(target(true), {
      kind: "pick_list",
      work_order_id: "wo-1",
    });
    assert.equal(target(false), null);
  });
});

it("says every reason a job is blocked, with the hold's own reason", () => {
  const order = {
    hold: { reason: "Waiting for parts", since: NOW.toISOString() },
    unmet: ["parts_kitted", "machine_available"],
  } as CrewRow["order"];
  const text = blockedText({
    order,
    reasons: ["on_hold", "not_ready", "late"],
  });
  assert.match(
    text,
    /^On hold: Waiting for parts · Not ready: [^,·]+, [^,·]+ · Late$/,
  );
  assert.equal(blockedText({ order, reasons: ["complete"] }), "Complete");
});

describe("asking about the backlog from Home", () => {
  const THEN = "2026-11-26T18:00:00.000Z";
  const reading = (
    ai: boolean,
    before: BacklogChangeAnswer["before"],
    stale = false,
  ): MonitorSlot<BacklogChangeAnswer> => ({
    value: {
      site_id: "s1",
      as_of: NOW.toISOString(),
      filters: openingBacklogView.filters,
      data: {
        before,
        after: backlog([job("1")], 5),
        insight: { ai, hidden: false, offered: false },
      },
    },
    failure: null,
    refreshing: false,
    stale,
    expired: false,
  });
  const then: Backlog = { ...backlog([], 5), as_of: THEN };

  it("isn't offered until Hum says Ask Hum would answer here", () => {
    assert.equal(backlogAskDates(reading(false, then)), undefined);
    assert.equal(
      backlogAskDates({ ...reading(true, then), value: null, expired: true }),
      undefined,
    );
  });

  it("keeps both the card's dates, and none it can't show", () => {
    assert.deepEqual(backlogAskDates(reading(true, then)), {
      from: THEN,
      to: backlog([], 5).as_of,
    });
    assert.equal(backlogAskDates(reading(true, then, true)), null);
    assert.equal(
      backlogAskDates(
        reading(true, {
          state: "unavailable",
          site_id: "s1",
          as_of: THEN,
          definition: "Definition words.",
          reason: "before_history",
          recorded_from: null,
        }),
      ),
      null,
    );
  });
});

it("opens Home's reads again for another role, and never for a guest", () => {
  const manager = withRole(sampleSession, "Manager");
  const key = phoneHomeKey(manager, ME);
  assert.ok(key);
  assert.equal(phoneHomeKey(manager, ME), key);
  assert.notEqual(phoneHomeKey(withRole(sampleSession, "Viewer"), ME), key);
  assert.equal(
    phoneHomeKey({ ...manager, guest: { ends_on: "2026-12-31" } }, ME),
    null,
  );
  assert.equal(phoneHomeKey(null, ME), null);
});
