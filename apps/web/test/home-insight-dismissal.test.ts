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
  closesInsight,
  homeInsightOffer,
  type InsightChoice,
  type SettledInsight,
  settledInsight,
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
const dismissed: InsightChoice = { kind: "dismissed", as_of: NOW };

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
  const choose = (
    choice: InsightChoice,
    saving: boolean | Promise<boolean> = true,
  ) =>
    settleHomeInsight({
      monitor,
      write: async () => ({ ok: await saving }),
      choice,
      keep: (chosen, current) => {
        settled = settledInsight(settled, chosen, current);
      },
    });
  const offer = () => homeInsightOffer(monitor.current(), settled);
  return { server, monitor, choose, offer };
}

describe("a choice about Home's Insight", () => {
  for (const [choice, hidden] of [
    [dismissed, false],
    [{ kind: "hidden" }, true],
  ] as const)
    it(`stays ${choice.kind} when a refresh asked for before lands late`, async (test) => {
      const { server, monitor, choose, offer } = await home(test);
      assert.ok(offer().change);
      let late = (_: Read) => {};
      server.next = new Promise<Read>((resolve) => {
        late = resolve;
      });
      const refreshing = monitor.retry("backlog");
      server.next = failed;
      assert.equal(await choose(choice), true);
      late(read(LATER));
      await refreshing;
      await settle();
      assert.equal(monitor.current().widgets.backlog.value?.as_of, NOW);
      assert.deepEqual(offer(), { change: null, hidden });
      assert.ok(monitor.current().view.evidence);
    });

  it("asks Hum afresh instead of waiting behind the old refresh", async (test) => {
    const { server, monitor, choose, offer } = await home(test);
    server.next = new Promise<Read>(() => {});
    void monitor.retry("backlog");
    server.next = read(LATER, { offered: false });
    await choose(dismissed);
    assert.equal(monitor.current().widgets.backlog.value?.as_of, LATER);
    assert.equal(offer().change, null);
  });

  it("offers a later change that Hum finds material again", async (test) => {
    const { server, monitor, choose, offer } = await home(test);
    server.next = failed;
    await choose(dismissed);
    assert.equal(offer().change, null);
    server.next = read(LATER);
    await monitor.retry("backlog");
    assert.equal(offer().change?.after.as_of, LATER);
  });

  it("keeps the change when the choice isn't saved", async (test) => {
    const { choose, offer } = await home(test);
    assert.equal(await choose(dismissed, false), false);
    assert.ok(offer().change);
  });

  it("shows Insights again once they are turned back on", async (test) => {
    const { server, choose, offer } = await home(test);
    server.next = failed;
    await choose({ kind: "hidden" });
    assert.equal(offer().hidden, true);
    server.next = read(LATER);
    await choose({ kind: "shown" });
    assert.equal(offer().hidden, false);
    assert.ok(offer().change);
  });
});

describe("a choice made on an older observation than Home's", () => {
  async function movedOn(test: TestContext, insight?: Partial<BacklogInsight>) {
    const at = await home(test);
    at.server.next = read(LATER, insight);
    await at.monitor.retry("backlog");
    at.server.next = failed;
    return at;
  }

  it("leaves the newer one offered when the older is dismissed or withdrawn", async (test) => {
    const { choose, offer } = await movedOn(test);
    assert.equal(await choose(dismissed), true);
    assert.equal(offer().change?.after.as_of, LATER);
    await choose({ kind: "dismissed", as_of: LATER });
    assert.equal(offer().change, null);
    await choose(dismissed);
    assert.equal(offer().change, null);
  });

  it("dismisses only what the person saw when a refresh lands during the save", async (test) => {
    const { server, monitor, choose, offer } = await home(test);
    let saved = (_: boolean) => {};
    const choosing = choose(
      dismissed,
      new Promise<boolean>((resolve) => {
        saved = resolve;
      }),
    );
    server.next = read(LATER);
    await monitor.retry("backlog");
    server.next = failed;
    saved(true);
    assert.equal(await choosing, true);
    assert.equal(offer().change?.after.as_of, LATER);
  });

  for (const [kind, hidden] of [
    ["hidden", true],
    ["off", false],
  ] as const)
    it(`takes the newer one away too when Insights are ${kind}`, async (test) => {
      const { choose, offer } = await movedOn(test);
      await choose({ kind });
      assert.deepEqual(offer(), { change: null, hidden });
    });

  it("keeps Insights turned on when the older one is then dismissed", async (test) => {
    const { choose, offer } = await movedOn(test, {
      offered: false,
      hidden: true,
    });
    assert.equal(offer().hidden, true);
    await choose({ kind: "shown" });
    await choose(dismissed);
    assert.equal(offer().hidden, false);
  });

  it("closes only the jobs it is about", () => {
    const older = { from: THEN, to: NOW };
    const newer = { from: THEN, to: LATER };
    assert.equal(closesInsight(dismissed, older), true);
    assert.equal(closesInsight(dismissed, newer), false);
    assert.equal(closesInsight({ kind: "hidden" }, newer), true);
    assert.equal(closesInsight({ kind: "off" }, newer), true);
  });
});
