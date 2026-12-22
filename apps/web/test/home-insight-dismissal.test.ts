import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
  type Backlog,
  type BacklogChangeAnswer,
  type BacklogInsight,
  type BacklogOrder,
  createMonitor,
  type MonitorRead,
  openingBacklogView,
} from "@hum/session";
import {
  homeInsightOffer,
  type SettledInsight,
  settleHomeInsight,
} from "../src/home/home-insight.ts";

const THEN = "2026-12-15T15:00:00.000Z";
const NOW = "2026-12-22T15:00:00.000Z";
const LATER = "2026-12-22T15:05:00.000Z";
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

type Read = MonitorRead<BacklogChangeAnswer>;
const read = (as_of = NOW, insight: Partial<BacklogInsight> = {}): Read => ({
  kind: "ok",
  value: {
    site_id: "site-1",
    as_of,
    filters: openingBacklogView.filters,
    data: {
      before: backlog(THEN, ["1"]),
      after: backlog(as_of, ["1", "2", "3", "4"]),
      insight: { ai: true, hidden: false, offered: true, ...insight },
    },
  },
});
const failed: Read = { kind: "failed", reason: "no_connection" };

async function home(test: TestContext) {
  const server = { next: read() as Read | Promise<Read> };
  const monitor = createMonitor({
    reads: {
      widget: async (widget) =>
        (widget === "backlog" ? await server.next : failed) as never,
      pin: async () => ({ kind: "failed", reason: "failed" }),
    },
    filters: openingBacklogView.filters,
  });
  test.after(() => monitor.close());
  await settle();
  let settled: SettledInsight | null = null;
  const choose = (hidden: boolean | null, ok = true) =>
    settleHomeInsight({
      monitor,
      write: async () => ({ ok }),
      hidden,
      keep: (next) => {
        settled = next;
      },
    });
  const offer = () => homeInsightOffer(monitor.current(), settled);
  return { server, monitor, choose, offer };
}

describe("a choice about Home's Insight", () => {
  for (const [choice, hidden] of [
    ["dismissed", null],
    ["hidden", true],
  ] as const)
    it(`stays ${choice} when a refresh asked for before lands late`, async (test) => {
      const { server, monitor, choose, offer } = await home(test);
      assert.ok(offer().change);
      let late = (_: Read) => {};
      server.next = new Promise<Read>((resolve) => {
        late = resolve;
      });
      const refreshing = monitor.retry("backlog");
      server.next = failed;
      assert.equal(await choose(hidden), true);
      late(read(LATER));
      await refreshing;
      await settle();
      assert.equal(monitor.current().widgets.backlog.value?.as_of, NOW);
      assert.deepEqual(offer(), { change: null, hidden: hidden === true });
      assert.ok(monitor.current().view.evidence);
    });

  it("asks Hum afresh instead of waiting behind the old refresh", async (test) => {
    const { server, monitor, choose, offer } = await home(test);
    server.next = new Promise<Read>(() => {});
    void monitor.retry("backlog");
    server.next = read(LATER, { offered: false });
    await choose(null);
    assert.equal(monitor.current().widgets.backlog.value?.as_of, LATER);
    assert.equal(offer().change, null);
  });

  it("offers a later change that Hum finds material again", async (test) => {
    const { server, monitor, choose, offer } = await home(test);
    server.next = failed;
    await choose(null);
    assert.equal(offer().change, null);
    server.next = read(LATER);
    await monitor.retry("backlog");
    assert.equal(offer().change?.after.as_of, LATER);
  });

  it("keeps the change when the choice isn't saved", async (test) => {
    const { choose, offer } = await home(test);
    assert.equal(await choose(null, false), false);
    assert.ok(offer().change);
  });

  it("shows Insights again once they are turned back on", async (test) => {
    const { server, choose, offer } = await home(test);
    server.next = failed;
    await choose(true);
    assert.equal(offer().hidden, true);
    server.next = read(LATER);
    await choose(false);
    assert.equal(offer().hidden, false);
    assert.ok(offer().change);
  });
});
