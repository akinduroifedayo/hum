import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CrewHomeAccess,
  type CrewHomeData,
  type CrewHomeFacts,
  type CrewHomeGroup,
  createCrewHome,
  createMonitor,
  crewHomeData,
  crewHomeView,
  crewTimersOf,
  type HomeState,
  type MonitorSlot,
  openingBacklogView,
  type PlacedOrder,
  parseMonitorAnswer,
  type Role,
  readinessOf,
  type SitePerson,
  sampleSession,
  type WorkOrder,
  type WorkOrderHold,
  type WorkOrderTime,
} from "../src/index.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const AT = "2026-12-22T15:00:00.000Z";
const START = "2026-12-22T14:15:00.000Z";
const TODAY = "2026-12-22";
const NONE = openingBacklogView.filters;

const person = (id: string, ...roles: Role[]): SitePerson => ({
  id,
  name: `Sample ${id}`,
  roles,
  active: true,
});
const crew = (id: string, ...member_ids: string[]) => ({
  id,
  site_id: SITE,
  name: `Crew ${id}`,
  shift_id: null,
  member_ids,
  archived_at: null,
  version: 1,
});

function order(id: string, over: Partial<WorkOrder> = {}): PlacedOrder {
  return {
    id,
    site_id: SITE,
    code: id.toUpperCase(),
    asset_id: "asset-1",
    location_id: "line-3",
    title: `Job ${id}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: null,
    status: "scheduled",
    status_since: START,
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: START,
    finish_by: "2026-12-31T00:00:00.000Z",
    readiness: [],
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: TODAY,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    follow_up_of: null,
    follow_up_step_id: null,
    created_by: "planner",
    created_at: START,
    version: 1,
    asset_name: "Filler",
    location_name: "Line 3",
    ...over,
  };
}
const unready = readinessOf({ permit_or_lockout: { met: false } });

const hold = (work_order_id: string): WorkOrderHold => ({
  id: `hold-${work_order_id}`,
  site_id: SITE,
  work_order_id,
  reason_key: "parts",
  reason: "Waiting for parts",
  note: null,
  from_status: "in_progress",
  started_at: START,
  held_by_name: "Sample tess",
  ended_at: null,
  end_kind: null,
  ended_by: null,
  ended_by_name: null,
  created_by: "tess",
  created_at: START,
  version: 1,
});
const start = (work_order_id: string, person_id: string): WorkOrderTime => ({
  id: `start-${work_order_id}-${person_id}`,
  site_id: SITE,
  work_order_id,
  person_id,
  kind: "start",
  started_at: START,
  ended_at: null,
  hold_id: null,
  stop_reason: null,
  created_by: person_id,
  created_at: START,
});

const people = [
  person("sam", "Supervisor"),
  person("lee", "Team lead"),
  person("tess", "Technician"),
  person("omar", "Technician"),
];

function facts(
  person_id: string,
  roles: Role[],
  over: Partial<CrewHomeFacts> = {},
): CrewHomeFacts {
  return {
    person_id,
    roles,
    now: new Date(AT),
    time_zone: "America/Chicago",
    crews: [crew("a", "sam", "lee", "tess"), crew("b", "lee", "omar")],
    leads: [],
    people,
    shifts: [],
    orders: [],
    timers: crewTimersOf([], [], [], AT),
    holds: [],
    worked: new Set(),
    ...over,
  };
}
const leadsA = [{ crew_id: "a", person_ids: ["lee"] }];

describe("who is working", () => {
  it("tells running, free, and a timer left on finished work apart", () => {
    const timers = crewTimersOf(
      [
        { id: "one", status: "in_progress" },
        { id: "two", status: "complete" },
      ],
      [start("one", "tess"), start("two", "omar")],
      [],
      AT,
    );
    assert.deepEqual(
      [...timers.working],
      [["tess", { order_id: "one", since: START }]],
    );
    assert.deepEqual([...timers.left_on], ["omar"]);
  });

  it("counts someone as working when an old timer was also left on finished work", () => {
    const timers = crewTimersOf(
      [
        { id: "old", status: "cancelled" },
        { id: "one", status: "in_progress" },
      ],
      [start("old", "tess"), start("one", "tess")],
      [],
      AT,
    );
    assert.equal(timers.working.get("tess")?.order_id, "one");
    assert.equal(timers.left_on.size, 0);
  });
});

describe("a Team lead's facts", () => {
  const orders = [
    order("held", { status: "on_hold", crew_id: "a", priority: 2 }),
    order("permit", { crew_id: "a", readiness: unready, priority: 1 }),
    order("tomorrow", {
      crew_id: "a",
      readiness: unready,
      scheduled_day: "2026-12-23",
    }),
    order("ready", { crew_id: "a" }),
    order("theirs", { status: "on_hold", crew_id: "b" }),
    order("person", { status: "on_hold", lead_id: "tess" }),
    order("cross", { status: "on_hold", crew_id: "b", lead_id: "tess" }),
  ];

  it("lists blocked work for the crew they lead and nothing of another crew's", () => {
    const data = crewHomeData(
      facts("lee", ["Team lead"], {
        leads: leadsA,
        orders,
        holds: [hold("held")],
      }),
    );
    assert.deepEqual(data.led, [
      { id: "a", name: "Crew a", blocked: ["permit", "held", "person"] },
    ]);
    assert.deepEqual([data.supervised, data.attention], [[], []]);
    const sent = JSON.stringify(data);
    for (const hidden of ["Crew b", "Job theirs", "Job cross"])
      assert.ok(!sent.includes(hidden), hidden);
    assert.deepEqual(data.orders.find((o) => o.id === "held")?.hold, {
      reason: "Waiting for parts",
      since: START,
    });
  });

  it("sends no crew, label or count without a designation, even to the work order's lead", () => {
    const data = crewHomeData(
      facts("lee", ["Team lead"], {
        orders: [...orders, order("own", { crew_id: "a", lead_id: "lee" })],
      }),
    );
    assert.deepEqual(data.led, []);
    assert.deepEqual(data.mine, { kind: "next", order_id: "permit" });
    assert.ok(!JSON.stringify(data).includes("Crew a"));
    assert.ok(!data.orders.some((o) => o.id === "held"));
  });

  it("leads with the job their timer runs on, then work in progress, then the next one", () => {
    const own = [
      order("first", { status: "in_progress", lead_id: "lee", priority: 1 }),
      order("timed", { status: "in_progress", lead_id: "lee", priority: 4 }),
      order("next", { lead_id: "lee" }),
    ];
    const mine = (given: PlacedOrder[], times: WorkOrderTime[] = []) =>
      crewHomeData(
        facts("lee", ["Team lead"], {
          orders: given,
          timers: crewTimersOf(given, times, [], AT),
        }),
      ).mine;
    assert.deepEqual(mine(own, [start("timed", "lee")]), {
      kind: "active",
      order_id: "timed",
      since: START,
    });
    assert.deepEqual(mine(own), {
      kind: "active",
      order_id: "first",
      since: null,
    });
    assert.deepEqual(mine(own.slice(2)), { kind: "next", order_id: "next" });
    assert.deepEqual(mine([]), { kind: "idle" });
  });

  it("never offers a held job as the next one, even when it leads today's list", () => {
    const held = order("held", {
      status: "on_hold",
      lead_id: "lee",
      priority: 1,
    });
    const mine = (...given: PlacedOrder[]) =>
      crewHomeData(facts("lee", ["Team lead"], { orders: given })).mine;
    assert.deepEqual(mine(held, order("next", { lead_id: "lee" })), {
      kind: "next",
      order_id: "next",
    });
    assert.deepEqual(mine(held), { kind: "idle" });
  });
});

describe("a Supervisor's facts", () => {
  const orders = [
    order("now", { status: "in_progress", lead_id: "tess" }),
    order("later", { lead_id: "tess", scheduled_day: "2026-12-24" }),
    order("late", { scheduled_day: "2026-12-20", priority: 2 }),
    order("stuck", { status: "on_hold", lead_id: "tess", priority: 1 }),
    order("done", { status: "complete", priority: 4 }),
    order("quiet"),
  ];
  const supervisor = (over: Partial<CrewHomeFacts> = {}) =>
    crewHomeData(
      facts("sam", ["Supervisor"], {
        orders,
        timers: crewTimersOf(orders, [start("now", "tess")], [], AT),
        ...over,
      }),
    );

  it("shows the crew they are on, with each person's work", () => {
    const { supervised, mine } = supervisor();
    assert.equal(mine, null);
    assert.deepEqual(
      supervised.map((c) => c.id),
      ["a"],
    );
    const members = new Map(
      supervised[0]?.members.map((m) => [m.person_id, m]),
    );
    assert.deepEqual(members.get("lee")?.status, { kind: "free" });
    assert.deepEqual(members.get("tess"), {
      person_id: "tess",
      name: "Sample tess",
      status: { kind: "working", order_id: "now", since: START },
      upcoming: ["later"],
      blocked: ["stuck"],
    });
  });

  it("never calls someone Free without confirmed time", () => {
    const kinds = (over: Partial<CrewHomeFacts>) =>
      supervisor(over).supervised[0]?.members.map((m) => m.status.kind);
    assert.deepEqual(kinds({ timers: null }), [
      "unknown",
      "unknown",
      "unknown",
    ]);
    const left = crewTimersOf(orders, [start("done", "tess")], [], AT);
    assert.deepEqual(kinds({ timers: left }), ["free", "free", "unknown"]);
  });

  it("puts what needs attention in priority order and leaves the rest out", () => {
    assert.deepEqual(supervisor().attention, ["stuck", "late", "done"]);
  });

  it("drops a crew they left or that was archived", () => {
    const gone = [
      crew("a", "lee", "tess"),
      { ...crew("c", "sam"), archived_at: AT },
    ];
    assert.deepEqual(supervisor({ crews: gone }).supervised, []);
  });

  it("leaves out a member whose access ended", () => {
    const left = people.map((p) =>
      p.id === "tess" ? { ...p, active: false } : p,
    );
    const { supervised } = supervisor({ people: left });
    assert.deepEqual(
      supervised[0]?.members.map((m) => m.person_id),
      ["sam", "lee"],
    );
  });
});

const slot = (
  data: CrewHomeData | null,
  over: Partial<MonitorSlot<CrewHomeData>> = {},
  site_id = SITE,
): MonitorSlot<CrewHomeData> => ({
  value: data && { site_id, as_of: AT, filters: NONE, data },
  failure: null,
  refreshing: false,
  stale: false,
  expired: false,
  ...over,
});

function access(
  roles: Role[],
  crewSlot: MonitorSlot<CrewHomeData>,
  surface: CrewHomeAccess["surface"] = "web",
) {
  const failed = async () => ({ kind: "failed", reason: "failed" }) as const;
  const monitor = createMonitor({
    reads: { widget: failed, pin: failed },
    filters: NONE,
  });
  const state = monitor.current();
  monitor.close();
  const opened: string[] = [];
  const given: CrewHomeAccess = {
    person_id: "sam",
    session: { ...sampleSession, rolesAt: { D02: roles, T01: roles } },
    monitor: { ...state, widgets: { ...state.widgets, crew: crewSlot } },
    surface,
    now: new Date("2026-12-22T15:30:00.000Z"),
    openOrder: (id) => opened.push(id),
  };
  return { given, opened };
}

function groups(given: CrewHomeAccess): CrewHomeGroup[] {
  const view = crewHomeView(given);
  assert.equal(view.state, "ready");
  return view.state === "ready" ? view.groups : [];
}
const kinds = (given: CrewHomeAccess) => groups(given).map((g) => g.kind);

const busy = [
  order("mine", { status: "in_progress", lead_id: "sam" }),
  order("theirs", { status: "in_progress", lead_id: "tess" }),
  order("held", { status: "on_hold", crew_id: "a" }),
];
const working = (orders: PlacedOrder[]) =>
  crewHomeData(
    facts("sam", ["Supervisor", "Technician"], {
      orders,
      holds: [hold("held")],
      timers: crewTimersOf(
        orders,
        orders.some((o) => o.id === "mine")
          ? [start("mine", "sam"), start("theirs", "tess")]
          : [],
        [],
        AT,
      ),
    }),
  );

describe("the arrangement", () => {
  it("puts a Team lead's work beside the blocked list on web and above it on phones", () => {
    const data = crewHomeData(
      facts("lee", ["Team lead"], { leads: leadsA, orders: busy }),
    );
    for (const [surface, arrangement] of [
      ["web", "beside"],
      ["phone", "stacked"],
    ] as const) {
      const { given } = access(["Team lead"], slot(data), surface);
      assert.partialDeepStrictEqual(crewHomeView(given), { arrangement });
      assert.deepEqual(kinds(given), ["my_work", "blocked"]);
    }
  });

  it("tells a crew with nothing blocked from leading no crew", () => {
    const at = (leads: CrewHomeFacts["leads"]) =>
      groups(
        access(
          ["Team lead"],
          slot(crewHomeData(facts("lee", ["Team lead"], { leads }))),
        ).given,
      );
    assert.deepEqual(at(leadsA)[1], {
      kind: "blocked",
      crews: [{ id: "a", name: "Crew a", rows: [] }],
    });
    assert.deepEqual(
      at([]).map((g) => g.kind),
      ["my_work"],
    );
  });

  it("puts the crew beside attention for a Supervisor", () => {
    const data = crewHomeData(facts("sam", ["Supervisor"], { orders: busy }));
    assert.deepEqual(kinds(access(["Supervisor"], slot(data)).given), [
      "crew",
      "attention",
    ]);
  });

  it("keeps a working Supervisor's positions and contracts idle work only on phones", () => {
    const both: Role[] = ["Supervisor", "Technician"];
    const shown = (orders: PlacedOrder[], surface: "web" | "phone") => {
      const { given } = access(both, slot(working(orders)), surface);
      const [first] = groups(given);
      assert.deepEqual(kinds(given), ["my_work", "crew", "attention"]);
      return first?.kind === "my_work" ? [first.work.kind, first.compact] : [];
    };
    assert.deepEqual(shown(busy, "phone"), ["active", false]);
    assert.deepEqual(shown([], "phone"), ["idle", true]);
    assert.deepEqual(shown([], "web"), ["idle", false]);
  });

  it("gives an expanded row its elapsed time, place, upcoming work and blockers", () => {
    const { given } = access(["Supervisor"], slot(working(busy)));
    const strip = groups(given).find((g) => g.kind === "crew");
    const tess = strip?.crews[0]?.members.find((m) => m.person_id === "tess");
    assert.partialDeepStrictEqual(tess?.status, {
      kind: "working",
      order: { id: "theirs", asset: "Filler", location: "Line 3" },
      elapsed_ms: 75 * 60_000,
    });
    assert.deepEqual([tess?.upcoming, tess?.blocked], [[], []]);
  });
});

describe("unread, stale and lost", () => {
  const data = working(busy);

  it("tells loading and a failed read from an empty result", () => {
    const at = (given: MonitorSlot<CrewHomeData>) =>
      crewHomeView(access(["Supervisor"], given).given);
    assert.deepEqual(at(slot(null)), { state: "loading" });
    assert.deepEqual(at(slot(null, { failure: "failed" })), {
      state: "failed",
      failure: "failed",
    });
    assert.deepEqual(at(slot(data, {}, "another-site")), { state: "loading" });
  });

  it("keeps a stale list with its date but no longer says who is Free or working", () => {
    const { given } = access(
      ["Supervisor"],
      slot(data, { stale: true, failure: "no_connection" }),
    );
    assert.partialDeepStrictEqual(crewHomeView(given), {
      as_of: AT,
      stale: true,
      failure: "no_connection",
    });
    const strip = groups(given).find((g) => g.kind === "crew");
    assert.ok(
      strip?.crews[0]?.members.every((m) => m.status.kind === "unknown"),
    );
  });

  it("drops each group with the role behind it, before the next read", () => {
    const holding = (...roles: Role[]) => access(roles, slot(data)).given;
    assert.deepEqual(kinds(holding("Technician", "Team lead")), ["my_work"]);
    assert.deepEqual(kinds(holding("Supervisor")), ["crew", "attention"]);
    const none = { state: "none" };
    for (const role of ["Technician", "Viewer", "Requester"] as const)
      assert.deepEqual(crewHomeView(holding(role)), none);
    assert.deepEqual(crewHomeView(holding()), none);
  });

  it("shows nothing to a guest or after access is lost", () => {
    const { given } = access(["Supervisor"], slot(data));
    const none = { state: "none" };
    const guest = { ...given.session, guest: { ends_on: "2026-12-31" } };
    assert.deepEqual(crewHomeView({ ...given, session: guest }), none);
    const lost = { ...given.monitor, lost: "access" as const };
    assert.deepEqual(crewHomeView({ ...given, monitor: lost }), none);
  });
});

describe("opening a job and coming back", () => {
  const HOME: HomeState = {
    filters: NONE,
    follows: [],
    position: { section: "crew", offset: 120 },
  };

  it("opens a job on show and returns to the same place once", () => {
    const { given, opened } = access(["Supervisor"], slot(working(busy)));
    const home = createCrewHome({ read: () => given });
    assert.equal(home.open("held", HOME), true);
    assert.deepEqual(opened, ["held"]);
    assert.deepEqual(home.back(), HOME);
    assert.equal(home.back(), null);
  });

  it("keeps the personal job and Planner day chosen beside the crew", () => {
    const { given } = access(["Supervisor"], slot(working(busy)));
    const home = createCrewHome({ read: () => given });
    const chosen = { ...HOME, job: "mine", planner_day: "2026-12-23" };
    assert.equal(home.open("held", chosen), true);
    assert.deepEqual(home.back(), chosen);
  });

  it("shows, opens and returns nothing once another person signs in", () => {
    const { given, opened } = access(["Supervisor"], slot(working(busy)));
    let now = given;
    const home = createCrewHome({ read: () => now });
    assert.equal(home.view().state, "ready");
    assert.equal(home.open("held", HOME), true);
    now = { ...given, person_id: "lee" };
    assert.deepEqual(home.view(), { state: "none" });
    assert.equal(home.open("held", HOME), false);
    assert.deepEqual([opened, home.back()], [["held"], null]);
  });

  it("opens nothing once the job or the role behind it is gone", () => {
    const { given, opened } = access(["Supervisor"], slot(working(busy)));
    let now = given;
    const home = createCrewHome({ read: () => now });
    assert.equal(home.open("elsewhere", HOME), false);
    now = access(["Viewer"], slot(working(busy))).given;
    assert.equal(home.open("held", HOME), false);
    assert.deepEqual([opened, home.back()], [[], null]);
  });

  it("forgets the place when the site changes", () => {
    const { given } = access(["Supervisor"], slot(working(busy)));
    let now = given;
    const home = createCrewHome({ read: () => now });
    home.open("held", HOME);
    now = { ...given, session: { ...given.session, currentSiteCode: "T01" } };
    assert.equal(home.back(), null);
  });
});

describe("reading the answer", () => {
  const read = (data: unknown) =>
    parseMonitorAnswer(
      "crew",
      { site_id: SITE, as_of: AT, filters: NONE, data },
      { site: SITE, filters: NONE },
    ).data;

  it("keeps it whole", () => {
    const data = working(busy);
    assert.deepEqual(read(JSON.parse(JSON.stringify(data))), data);
  });

  it("never reads a malformed status as Free or a missing list as empty", () => {
    const data = working(busy);
    assert.throws(() => read({ ...data, attention: undefined }));
    assert.throws(() =>
      read({
        ...data,
        supervised: [
          {
            id: "a",
            name: "Crew a",
            members: [
              {
                person_id: "tess",
                name: "Sample tess",
                status: { kind: "resting" },
                upcoming: [],
                blocked: [],
              },
            ],
          },
        ],
      }),
    );
  });
});
