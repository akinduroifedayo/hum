import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
  type Backlog,
  type BacklogChangeAnswer,
  type BacklogInsight,
  type BacklogOrder,
  compareBacklog,
  createMonitor,
  type MonitorRefusal,
  monitorContext,
  openingBacklogView,
} from "@hum/session";
import { homeChangeScope } from "../src/ask/ask-model.ts";
import { createBacklogApi } from "../src/backlog-api.ts";
import {
  createInsightRead,
  homeInsightShown,
  type OpenInsight,
  type SettledInsight,
  settleHomeInsight,
} from "../src/home/home-insight.ts";
import { createHomeRead } from "../src/home/home-read.ts";

const DATES = {
  from: "2026-12-15T15:00:00.000Z",
  to: "2026-12-22T15:00:00.000Z",
};
const LATER = {
  from: "2026-12-15T15:01:00.000Z",
  to: "2026-12-22T15:01:00.000Z",
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

const order = (id: string): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: null,
  locations: [{ id: "loc-1", code: null, name: "Line 3" }],
  assigned: [],
});
const backlog = (as_of: string, ids: string[]): Backlog => ({
  state: "available",
  site_id: "site-1",
  as_of,
  definition: "Definition words.",
  orders: ids.map(order),
  limits: { count: null, hours: null },
});
const answer = (
  { from, to } = DATES,
  ids = ["1", "2", "3", "4"],
  insight: Partial<BacklogInsight> = {},
): BacklogChangeAnswer => ({
  before: backlog(from, ["1"]),
  after: backlog(to, ids),
  insight: { ai: true, hidden: false, offered: true, ...insight },
});
const changeOf = ({ before, after }: BacklogChangeAnswer) => {
  assert.ok(before.state === "available");
  return compareBacklog(before, after);
};
const seen = changeOf(answer());
const live = changeOf(answer(LATER, ["1", "7", "8", "9"]));

async function opened(test: TestContext, first: BacklogChangeAnswer) {
  const server = { status: 200, body: first as unknown };
  const asked: string[] = [];
  const api = createBacklogApi(async (input) => {
    asked.push(String(input));
    return Response.json(await server.body, { status: server.status });
  });
  const store = createHomeRead({
    read: createInsightRead("site-1", DATES, api),
  });
  test.after(() => store.close());
  while (store.current()?.refreshing) await settle();
  const open: OpenInsight = { dates: DATES, seen };
  const shown = () =>
    homeInsightShown({
      offered: live,
      open,
      slot: store.current(),
      confirmed: true,
      lost: false,
    });
  return { server, asked, store, shown };
}

async function besideHome(test: TestContext) {
  const { server, store } = await opened(test, answer());
  const home = {
    next: { kind: "failed", reason: "no_connection" } as MonitorRefusal,
    asked: 0,
  };
  const monitor = createMonitor({
    reads: {
      widget: async (widget) => {
        if (widget === "backlog") home.asked += 1;
        return widget === "backlog"
          ? home.next
          : { kind: "failed", reason: "no_connection" };
      },
      pin: async () => ({ kind: "failed", reason: "no_connection" }),
    },
    filters: openingBacklogView.filters,
  });
  test.after(() => monitor.close());
  await settle();
  const shown = (open: OpenInsight | null = { dates: DATES, seen }) => {
    const { lost, widgets } = monitor.current();
    return homeInsightShown({
      offered: live,
      open,
      slot: store.current(),
      confirmed: Boolean(widgets.backlog.value),
      lost: lost !== null,
    });
  };
  return { server, store, home, monitor, shown };
}

describe("the jobs behind an open Insight", () => {
  it("keep their dates and jobs while Home reads later ones", async (test) => {
    const { asked, store, shown } = await opened(test, answer());
    await store.refresh();
    const now = shown();
    assert.ok(now.kind === "open" && now.change);
    assert.deepEqual(
      now.change.joined.map(({ id }) => id),
      ["2", "3", "4"],
    );
    assert.equal(asked.length, 2);
    for (const path of asked) {
      const url = new URL(path, "https://hum.invalid");
      assert.equal(url.pathname, "/api/sites/site-1/backlog/change");
      assert.deepEqual(Object.fromEntries(url.searchParams), DATES);
    }
  });

  it("go to Reports and Ask Hum on those dates, for the whole site", async (test) => {
    const { shown } = await opened(test, answer());
    const now = shown();
    assert.ok(now.kind === "open" && now.change);
    const place = { section: "insight", offset: 240 } as const;
    assert.deepEqual(monitorContext(now.change, "jobs", place), {
      site_id: "site-1",
      ...DATES,
      filters: openingBacklogView.filters,
      view: "jobs",
      return_to: place,
    });
    assert.deepEqual(
      homeChangeScope(monitorContext(now.change, "ask", place)),
      {
        source: "home",
        filters: openingBacklogView.filters,
        from: DATES.from,
      },
    );
  });

  it("refuse an answer for any other dates", async (test) => {
    const { shown } = await opened(test, answer(LATER));
    const now = shown();
    assert.ok(now.kind === "open");
    assert.equal(now.jobs.value, null);
    assert.equal(now.jobs.failure, "failed");
  });

  it("stay, marked old, when a refresh fails", async (test) => {
    const { server, store, shown } = await opened(test, answer());
    server.status = 500;
    await store.refresh();
    const now = shown();
    assert.ok(now.kind === "open");
    assert.equal(now.change?.joined.length, 3);
    assert.equal(now.jobs.stale, true);
  });

  it("go once the person loses access", async (test) => {
    const { server, store, shown } = await opened(test, answer());
    server.status = 404;
    server.body = { error: "not_found" };
    await store.refresh();
    assert.deepEqual(shown(), { kind: "withdrawn", why: "off" });
  });

  for (const [said, insight, why] of [
    ["dismissed", { offered: false }, "dismissed"],
    ["hidden", { offered: false, hidden: true }, "hidden"],
    ["AI turned off", { offered: false, ai: false }, "off"],
    ["hidden with AI off", { offered: false, ai: false, hidden: true }, "off"],
  ] as const)
    it(`go once a reread says ${said}, as on another device`, async (test) => {
      const { server, store, shown } = await opened(test, answer());
      server.body = answer(DATES, undefined, insight);
      await store.refresh();
      assert.deepEqual(shown(), { kind: "withdrawn", why });
    });
});

describe("open jobs beside Home's own readings", () => {
  it("show once they are read, even while Home has no reading yet", async (test) => {
    const { monitor, shown } = await besideHome(test);
    assert.equal(monitor.current().widgets.backlog.value, null);
    const now = shown();
    assert.ok(now.kind === "open" && now.jobs.value);
    assert.equal(now.change?.joined.length, 3);
  });

  for (const loss of ["access", "session"] as const)
    it(`go as soon as Home learns of lost ${loss}, and a late answer can't bring them back`, async (test) => {
      const { server, store, home, monitor, shown } = await besideHome(test);
      assert.equal(shown().kind, "open");
      let land = (_: BacklogChangeAnswer) => {};
      server.body = new Promise<BacklogChangeAnswer>((resolve) => {
        land = resolve;
      });
      const refreshing = store.refresh();
      home.next = { kind: "lost", loss };
      await monitor.retry("backlog");
      assert.ok(store.current()?.value);
      assert.deepEqual(shown(), { kind: "withdrawn", hidden: false });
      assert.deepEqual(shown(null), { kind: "none" });

      land(answer());
      await refreshing;
      assert.ok(store.current()?.value);
      assert.deepEqual(shown(), { kind: "withdrawn", hidden: false });

      const kept: (SettledInsight | null)[] = [];
      const { asked } = home;
      await settleHomeInsight({
        monitor,
        write: async () => ({ ok: true }),
        hidden: null,
        keep: (next) => {
          kept.push(next);
          store.close();
        },
      });
      assert.deepEqual(kept, [null]);
      assert.equal(home.asked, asked);
      assert.equal(store.current()?.value, null);
      assert.deepEqual(shown(null), { kind: "none" });
    });
});

describe("an Insight before its jobs are read", () => {
  it("follows Home's readings while closed", () => {
    const closed = {
      open: null,
      slot: undefined,
      confirmed: true,
      lost: false,
    };
    assert.deepEqual(homeInsightShown({ ...closed, offered: live }), {
      kind: "closed",
      change: live,
    });
    assert.deepEqual(homeInsightShown({ ...closed, offered: null }), {
      kind: "none",
    });
  });

  it("keeps the words the person opened only while Home's reading stands", () => {
    for (const [confirmed, change] of [
      [true, seen],
      [false, null],
    ] as const) {
      const now = homeInsightShown({
        offered: live,
        open: { dates: DATES, seen },
        slot: undefined,
        confirmed,
        lost: false,
      });
      assert.ok(now.kind === "open");
      assert.equal(now.change, change);
      assert.equal(now.jobs.value, null);
    }
  });
});
