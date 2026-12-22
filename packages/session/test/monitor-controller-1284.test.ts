import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import {
  type BacklogFilters,
  backlogViewSettings,
  createCrewHome,
  createMonitor,
  type HomePin,
  MONITOR_EXPIRES_MS,
  MONITOR_READ_MS,
  MONITOR_REFRESH_MS,
  MONITOR_STALE_MS,
  type MonitorData,
  type MonitorPin,
  type MonitorRead,
  type MonitorReads,
  type MonitorWidget,
  monitorRefusal,
  newReportChart,
  openingBacklogView,
  sampleSession,
  withRole,
} from "../src/index.ts";

const NONE = openingBacklogView.filters;
const ASSET = "20000000-0000-4000-8000-000000000001";
const AT = "2026-12-22T15:00:00.000Z";
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const removedPin = (id: string) =>
  ({
    id,
    kind: "backlog",
    view_id: "view-1",
    link: "linked",
    state: "source_removed",
  }) as const;

const followingPin = (id: string): HomePin => ({
  id,
  kind: "backlog",
  view_id: "view-1",
  link: "linked",
  state: "available",
  name: "Backlog",
  settings: backlogViewSettings(openingBacklogView),
  filters: { asset: { from: "home" } },
});

const widgetPin = (id: string, home: "location"[] = []): MonitorPin => ({
  widget: {
    id,
    revision: 1,
    chart: { ...newReportChart(id, "cost_total"), title: "Cost" },
    home,
  },
  home: {},
  result: null,
});

const reportPin = (id: string, open: boolean): MonitorPin => {
  const placed = { id, report_id: "report-1", chart_id: "chart-1" };
  return {
    report_pin: open
      ? {
          ...placed,
          state: "available",
          report_name: "Published cost",
          chart: newReportChart("chart-1", "cost_total"),
          filters: { location: { from: "home" } },
        }
      : { ...placed, state: "unavailable" },
    home: {},
    result: null,
  };
};

function example(): MonitorData {
  const backlog = {
    state: "available",
    site_id: "site-1",
    as_of: AT,
    definition: "Definition words.",
    orders: [],
    limits: { count: null, hours: null },
  } as const;
  return {
    assigned_work: { scope: "mine", orders: [] },
    maintenance: { today: "2026-12-22", rows: [] },
    low_stock: { items: [] },
    recent_activity: { events: [] },
    backlog: {
      before: { ...backlog, orders: [] },
      after: { ...backlog, orders: [] },
      insight: { ai: false, hidden: false, offered: false },
    },
    pins: [],
    crew: {
      today: "2026-12-22",
      mine: null,
      led: [],
      supervised: [],
      attention: [],
      orders: [],
    },
  };
}

type Answered = MonitorRead<never> | "hang" | undefined;

interface Opening {
  follows?: MonitorWidget[];
  pins?: string[];
}

function open(t: TestContext, { follows = [], pins = [] }: Opening = {}) {
  t.mock.timers.enable({
    apis: ["setInterval", "setTimeout", "Date"],
    now: Date.parse(AT),
  });
  const data: MonitorData = { ...example(), pins: pins.map(removedPin) };
  const asked: { key: string; filters: BacklogFilters }[] = [];
  const answers = new Map<string, Answered>();
  const held: (() => void)[] = [];
  async function read<T>(
    key: string,
    filters: BacklogFilters,
    value: T,
  ): Promise<MonitorRead<T>> {
    asked.push({ key, filters });
    const given = answers.get(key);
    if (given === "hang") await new Promise<void>((done) => held.push(done));
    else if (given) return given;
    const as_of = new Date().toISOString();
    return {
      kind: "ok",
      value: { site_id: "site-1", as_of, filters, data: value },
    };
  }
  const chartPins = new Map<string, MonitorPin>();
  const viewPin = (id: string): MonitorPin => {
    const listed = data.pins.find((pin) => pin.id === id);
    return {
      pin: listed && "view_id" in listed ? listed : removedPin(id),
      home: {},
      backlog: null,
      compliance: null,
    };
  };
  const reads: MonitorReads = {
    widget: (widget, filters) => read(widget, filters, data[widget]),
    pin: (id) => read(id, NONE, chartPins.get(id) ?? viewPin(id)),
  };
  let write = () => {};
  const monitor = createMonitor({
    reads,
    filters: NONE,
    follows,
    dataChanged(listener) {
      write = listener;
      return () => {
        write = () => {};
      };
    },
  });
  t.after(() => monitor.close());
  const count = (key: string) => asked.filter((a) => a.key === key).length;
  const slot = <W extends MonitorWidget>(widget: W) =>
    monitor.current().widgets[widget];
  return {
    monitor,
    data,
    chartPins,
    answers,
    asked,
    held,
    count,
    slot,
    write: () => write(),
  };
}

it("refreshes on its own and when data changes, and says when each widget last did", async (t) => {
  const m = open(t);
  assert.equal(m.slot("low_stock").refreshing, true);
  assert.equal(m.slot("low_stock").value, null);
  await settle();
  assert.equal(m.slot("low_stock").value?.as_of, AT);
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await settle();
  assert.equal(m.count("low_stock"), 2);
  assert.equal(
    m.slot("low_stock").value?.as_of,
    new Date(Date.parse(AT) + MONITOR_REFRESH_MS).toISOString(),
  );
  m.write();
  await settle();
  assert.equal(m.count("low_stock"), 3);
});

it("reads once more when data changes during a read", async (t) => {
  const m = open(t);
  await settle();
  m.answers.set("low_stock", "hang");
  m.write();
  m.write();
  m.write();
  m.answers.delete("low_stock");
  for (const release of m.held.splice(0)) release();
  await settle();
  assert.equal(m.count("low_stock"), 3);
  assert.equal(m.slot("low_stock").refreshing, false);
});

it("drops an answer asked for before a reread, however the reread ends", async (t) => {
  const m = open(t);
  await settle();
  m.answers.set("backlog", "hang");
  const before = m.monitor.retry("backlog");
  t.mock.timers.setTime(Date.parse(AT) + 1000);
  m.answers.set("backlog", { kind: "failed", reason: "no_connection" });
  await m.monitor.reread("backlog");
  for (const release of m.held.splice(0)) release();
  await before;
  await settle();
  assert.equal(m.count("backlog"), 3);
  assert.partialDeepStrictEqual(m.slot("backlog"), {
    failure: "no_connection",
    refreshing: false,
    value: { as_of: AT },
  });
});

it("fails one widget with its reason, keeps its dated value, and retries it alone", async (t) => {
  const m = open(t);
  await settle();
  m.answers.set("maintenance", { kind: "failed", reason: "failed" });
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await settle();
  assert.partialDeepStrictEqual(m.slot("maintenance"), {
    failure: "failed",
    stale: true,
    value: { as_of: AT },
  });
  assert.partialDeepStrictEqual(m.slot("low_stock"), {
    failure: null,
    stale: false,
  });

  m.answers.delete("maintenance");
  const others = m.count("low_stock");
  await m.monitor.retry("maintenance");
  assert.partialDeepStrictEqual(m.slot("maintenance"), {
    failure: null,
    stale: false,
  });
  assert.equal(m.count("low_stock"), others);
});

it("turns a read that throws or never answers into a failure", async (t) => {
  const m = open(t);
  await settle();
  m.answers.set("low_stock", "hang");
  void m.monitor.retry("low_stock");
  t.mock.timers.tick(MONITOR_READ_MS);
  await settle();
  assert.partialDeepStrictEqual(m.slot("low_stock"), {
    failure: "no_connection",
    refreshing: false,
    stale: true,
  });
});

it("marks an old value stale, then stops showing it once access is unconfirmed too long", async (t) => {
  const m = open(t);
  await settle();
  m.answers.set("assigned_work", { kind: "failed", reason: "no_connection" });
  t.mock.timers.tick(MONITOR_STALE_MS);
  await settle();
  assert.partialDeepStrictEqual(m.slot("assigned_work"), {
    failure: "no_connection",
    stale: true,
    expired: false,
    value: { as_of: AT },
  });
  t.mock.timers.tick(MONITOR_EXPIRES_MS);
  await settle();
  assert.deepEqual(m.slot("assigned_work"), {
    value: null,
    failure: "no_connection",
    refreshing: false,
    stale: false,
    expired: true,
  });
});

it("ages what it shows by the clock while timers are suspended, keeping one object between changes", async (t) => {
  const m = open(t, { pins: ["pin-1"] });
  await settle();
  const reads = m.asked.length;
  const at = (age: number) => {
    t.mock.timers.setTime(Date.parse(AT) + age);
    const state = m.monitor.current();
    assert.equal(m.monitor.current(), state);
    return state;
  };
  const fresh = m.monitor.current();
  assert.equal(at(MONITOR_STALE_MS - 1), fresh);

  const stale = at(MONITOR_STALE_MS);
  assert.notEqual(stale, fresh);
  for (const slot of Object.values(stale.widgets))
    assert.partialDeepStrictEqual(slot, {
      stale: true,
      expired: false,
      value: { as_of: AT },
    });
  assert.equal(stale.pins[0]?.slot.stale, true);
  assert.equal(at(MONITOR_EXPIRES_MS - 1), stale);

  const expired = at(MONITOR_EXPIRES_MS);
  for (const slot of Object.values(expired.widgets))
    assert.partialDeepStrictEqual(slot, {
      stale: false,
      expired: true,
      value: null,
    });
  assert.deepEqual(expired.pins, []);
  assert.equal(at(MONITOR_EXPIRES_MS * 2), expired);
  assert.equal(m.asked.length, reads);

  await m.monitor.refresh();
  assert.partialDeepStrictEqual(m.slot("low_stock"), {
    stale: false,
    expired: false,
  });
  assert.notEqual(m.slot("low_stock").value, null);
  assert.equal(m.monitor.current().pins.length, 1);
});

it("stops saying who is Free once stale, withholds the crew once expired, and clears it on lost access", async (t) => {
  const m = open(t);
  await settle();
  m.data.crew = {
    ...m.data.crew,
    supervised: [
      {
        id: "crew-1",
        name: "Crew 1",
        members: [
          {
            person_id: "person-2",
            name: "Sample tess",
            status: { kind: "free" },
            upcoming: [],
            blocked: [],
          },
        ],
      },
    ],
  };
  await m.monitor.refresh();
  const session = {
    ...withRole(sampleSession, "Supervisor"),
    sites: sampleSession.sites.map((site) => ({ ...site, id: "site-1" })),
  };
  const home = createCrewHome({
    read: () => ({
      person_id: "person-1",
      session,
      monitor: m.monitor.current(),
      surface: "web",
      now: new Date(),
      openOrder: () => {},
    }),
  });
  const statuses = () => {
    const view = home.view();
    assert.ok(view.state === "ready");
    return view.groups.flatMap((group) =>
      group.kind === "crew"
        ? group.crews.flatMap(({ members }) =>
            members.map(({ status }) => status.kind),
          )
        : [],
    );
  };
  const age = (ms: number) => t.mock.timers.setTime(Date.parse(AT) + ms);

  assert.deepEqual(statuses(), ["free"]);
  age(MONITOR_STALE_MS);
  assert.deepEqual(statuses(), ["unknown"]);
  age(MONITOR_EXPIRES_MS);
  assert.deepEqual(home.view(), {
    state: "expired",
    failure: null,
    refreshing: false,
  });
  await m.monitor.refresh();
  assert.deepEqual(statuses(), ["free"]);

  m.answers.set("crew", { kind: "lost", loss: "access" });
  await m.monitor.retry("crew");
  assert.deepEqual(home.view(), { state: "none" });
});

it("dates access from when a read was asked, however late its answer lands", async (t) => {
  for (const [late, expired] of [
    [MONITOR_EXPIRES_MS - 1, false],
    [MONITOR_EXPIRES_MS, true],
  ] as const)
    await t.test(`${late} ms`, async (t) => {
      const m = open(t);
      await settle();
      m.answers.set("low_stock", "hang");
      const retried = m.monitor.retry("low_stock");
      t.mock.timers.setTime(Date.parse(AT) + late);
      for (const release of m.held.splice(0)) release();
      await retried;
      const slot = m.slot("low_stock");
      assert.deepEqual(
        [slot.refreshing, slot.stale, slot.expired],
        [false, !expired, expired],
      );
      assert.equal(
        slot.value?.as_of ?? null,
        expired ? null : new Date(Date.parse(AT) + late).toISOString(),
      );
    });
});

it("keeps nothing to read once closed, even from an answer that lands later", async (t) => {
  const empty = (m: ReturnType<typeof open>) => {
    const state = m.monitor.current();
    assert.deepEqual(state.pins, []);
    for (const slot of Object.values(state.widgets))
      assert.deepEqual(slot, {
        value: null,
        failure: null,
        refreshing: false,
        stale: false,
        expired: false,
      });
    return state;
  };
  await t.test("with a read in flight", async (t) => {
    const m = open(t, { pins: ["pin-1"] });
    await settle();
    m.answers.set("low_stock", "hang");
    void m.monitor.retry("low_stock");
    m.monitor.close();
    const closed = empty(m);
    for (const release of m.held.splice(0)) release();
    await settle();
    t.mock.timers.setTime(Date.parse(AT) + MONITOR_EXPIRES_MS);
    assert.equal(empty(m), closed);
  });
  await t.test("by a listener as a refresh starts", async (t) => {
    const m = open(t, { pins: ["pin-1"] });
    await settle();
    const reads = m.asked.length;
    m.monitor.subscribe(() => m.monitor.close());
    await m.monitor.refresh();
    await settle();
    empty(m);
    assert.equal(m.asked.length, reads);
  });
});

it("clears every value and stops at once when access or the session is lost", async (t) => {
  for (const loss of ["access", "session"] as const)
    await t.test(loss, async (t) => {
      const m = open(t, { pins: ["pin-1"] });
      await settle();
      m.answers.set("recent_activity", { kind: "lost", loss });
      t.mock.timers.tick(MONITOR_REFRESH_MS);
      await settle();
      const state = m.monitor.current();
      assert.equal(state.lost, loss);
      assert.deepEqual(state.pins, []);
      for (const slot of Object.values(state.widgets))
        assert.deepEqual([slot.value, slot.refreshing], [null, false]);
      const reads = m.asked.length;
      t.mock.timers.tick(MONITOR_REFRESH_MS * 3);
      m.write();
      await m.monitor.refresh();
      assert.equal(m.asked.length, reads);
    });
});

it("follows Home filters only where asked, and never shows an answer for other filters", async (t) => {
  const m = open(t, { follows: ["maintenance", "low_stock"] });
  await settle();
  const home = { ...NONE, asset: ASSET };
  m.answers.set("maintenance", "hang");
  m.monitor.setFilters(home);
  assert.equal(m.slot("maintenance").value, null);
  assert.equal(m.asked.at(-1)?.key, "maintenance");
  assert.deepEqual(m.asked.at(-1)?.filters, home);
  assert.equal(m.count("assigned_work"), 1);
  assert.equal(m.count("low_stock"), 1);

  m.answers.delete("maintenance");
  m.monitor.setFilters(NONE);
  await settle();
  for (const release of m.held.splice(0)) release();
  await settle();
  assert.deepEqual(m.slot("maintenance").value?.filters, NONE);

  assert.equal(m.monitor.follow("low_stock", true), false);
  assert.equal(m.monitor.current().following.low_stock.follows, false);
  assert.equal(m.monitor.follow("assigned_work", true), true);
  assert.equal(m.monitor.current().following.assigned_work.follows, true);
});

it("reads a pin that follows Home again when Home's filters change, and no other", async (t) => {
  const m = open(t);
  await settle();
  m.data.pins = [followingPin("pin-1"), removedPin("pin-2")];
  await m.monitor.refresh();
  await settle();
  const values = () =>
    m.monitor.current().pins.map(({ slot }) => slot.value !== null);
  assert.deepEqual(values(), [true, true]);

  const before = [m.count("pin-1"), m.count("pin-2")] as const;
  m.monitor.setFilters({ ...NONE, asset: ASSET });
  assert.deepEqual(values(), [false, true]);
  await settle();
  assert.deepEqual(values(), [true, true]);
  assert.deepEqual(
    [m.count("pin-1"), m.count("pin-2")],
    [before[0] + 1, before[1]],
  );
});

it("reads widgets and published pins apart, rereads those that follow Home, and clears a revoked one", async (t) => {
  const m = open(t);
  await settle();
  m.data.pins = [
    { id: "own", kind: "widget" },
    { id: "follows", kind: "widget" },
    { id: "report", kind: "report" },
  ];
  m.chartPins.set("own", widgetPin("own"));
  m.chartPins.set("follows", widgetPin("follows", ["location"]));
  m.chartPins.set("report", reportPin("report", true));
  await m.monitor.refresh();
  await settle();
  const counts = () => ["own", "follows", "report"].map(m.count);
  const slots = () => m.monitor.current().pins.map(({ slot }) => slot);
  assert.deepEqual(counts(), [1, 1, 1]);

  m.monitor.setFilters({ ...NONE, location: ASSET });
  await settle();
  assert.deepEqual(counts(), [1, 2, 2]);

  m.answers.set("own", { kind: "failed", reason: "failed" });
  m.chartPins.set("report", reportPin("report", false));
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await settle();
  assert.deepEqual(
    slots().map(({ failure }) => failure),
    ["failed", null, null],
  );
  assert.partialDeepStrictEqual(slots()[0], {
    stale: true,
    value: { as_of: AT },
  });
  assert.deepEqual(slots()[2]?.value?.data, reportPin("report", false));
  assert.equal(m.monitor.current().lost, null);
});

it("gives each pin its own read, in Home's order, and drops a removed one", async (t) => {
  const m = open(t, { pins: ["pin-2", "pin-1"] });
  await settle();
  const ids = () => m.monitor.current().pins.map((pin) => pin.id);
  assert.deepEqual(ids(), ["pin-2", "pin-1"]);
  m.answers.set("pin-1", { kind: "failed", reason: "failed" });
  await m.monitor.retryPin("pin-1");
  assert.deepEqual(
    m.monitor.current().pins.map(({ slot }) => slot.failure),
    [null, "failed"],
  );

  m.answers.set("pin-2", { kind: "lost", loss: "access" });
  m.data.pins = [removedPin("pin-1")];
  await m.monitor.retryPin("pin-2");
  await settle();
  assert.equal(m.monitor.current().lost, null);
  assert.deepEqual(ids(), ["pin-1"]);
});

it("tells listeners about each change and stops when closed", async (t) => {
  const m = open(t);
  let heard = 0;
  m.monitor.subscribe(() => heard++);
  await settle();
  assert.ok(heard > 0);
  const same = m.monitor.current();
  assert.equal(m.monitor.current(), same);
  m.monitor.close();
  const reads = m.asked.length;
  heard = 0;
  t.mock.timers.tick(MONITOR_REFRESH_MS * 2);
  m.write();
  await settle();
  assert.deepEqual([m.asked.length, heard], [reads, 0]);
});

it("tells a lost session from lost access and from a failure", () => {
  for (const [code, read] of [
    ["session_ended", { kind: "lost", loss: "session" }],
    ["signed_out", { kind: "lost", loss: "session" }],
    ["guest_access_ended", { kind: "lost", loss: "session" }],
    ["not_found", { kind: "lost", loss: "access" }],
    ["role_refused", { kind: "lost", loss: "access" }],
    ["not_allowed", { kind: "lost", loss: "access" }],
    ["no_connection", { kind: "failed", reason: "no_connection" }],
    ["server_error", { kind: "failed", reason: "failed" }],
  ] as const)
    assert.deepEqual(monitorRefusal(code), read, code);
});
