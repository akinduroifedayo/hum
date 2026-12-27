import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import {
  createMonitor,
  createPlannerHome,
  createShortageBoard,
  MONITOR_REFRESH_MS,
  type MonitorReads,
  openingBacklogView,
  sampleSession,
  withRole,
} from "../src/index.ts";

// Home and Monitor read again each minute and after a save. Only what a
// person opens, filters or refreshes is theirs, so only that may tell them
// of a rejection (#1488, Approval rule 7).

const NONE = openingBacklogView.filters;
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const failed = { kind: "failed", reason: "failed" } as const;

function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const asked: string[] = [];
  let write = () => {};
  return {
    dataChanged(listener: () => void) {
      write = listener;
      return () => {};
    },
    read: (by: string) => async () => {
      asked.push(by);
      return failed;
    },
    widgets: (by: string): MonitorReads => ({
      async widget(widget) {
        asked.push(`${by} ${widget}`);
        return failed;
      },
      pin: async () => failed,
    }),
    /** Who asked since the last look, once each. */
    async asked() {
      await settle();
      return [...new Set(asked.splice(0))].map((by) => by.split(" ")[0]);
    },
    all: () => asked.splice(0),
    minute: () => t.mock.timers.tick(MONITOR_REFRESH_MS),
    write: () => write(),
  };
}

it("asks for every Monitor widget as the timer each minute and after a save, and as the person otherwise", async (t) => {
  const c = clock(t);
  const monitor = createMonitor({
    reads: c.widgets("person"),
    again: c.widgets("timer"),
    filters: NONE,
    follows: ["assigned_work", "maintenance", "recent_activity"],
    dataChanged: c.dataChanged,
  });
  t.after(() => monitor.close());
  const every = Object.keys(monitor.current().widgets).sort();
  const by = async (act: () => unknown) => {
    act();
    await settle();
    return c.all().sort();
  };
  const all = (who: string) => every.map((widget) => `${who} ${widget}`);
  assert.deepEqual(await by(() => {}), all("person"), "opening it");
  assert.deepEqual(await by(c.minute), all("timer"));
  assert.deepEqual(await by(c.write), all("timer"));
  assert.deepEqual(await by(() => monitor.refresh()), all("person"));
  assert.deepEqual(
    await by(() => monitor.refresh(true)),
    all("timer"),
    "a connection that came back",
  );
  assert.deepEqual(await by(() => monitor.retry("crew")), ["person crew"]);
  assert.deepEqual(
    await by(() => monitor.setFilters({ ...NONE, asset: "a-1" })),
    ["person assigned_work", "person maintenance", "person recent_activity"],
    "a filter change",
  );
});

it("asks for the shortages the same way", async (t) => {
  const c = clock(t);
  const board = createShortageBoard({
    read: c.read("person"),
    again: c.read("timer"),
    access: () => ({
      person_id: "p-1",
      session: withRole(sampleSession, "Storekeeper"),
    }),
    dataChanged: c.dataChanged,
  });
  t.after(() => board.close());
  assert.deepEqual(await c.asked(), ["person"]);
  c.minute();
  assert.deepEqual(await c.asked(), ["timer"]);
  c.write();
  assert.deepEqual(await c.asked(), ["timer"]);
  void board.refresh();
  assert.deepEqual(await c.asked(), ["person"]);
  void board.refresh(true);
  assert.deepEqual(await c.asked(), ["timer"]);
});

it("asks for the Planner's week the same way", async (t) => {
  const c = clock(t);
  const home = createPlannerHome({
    who: () => ({
      person_id: "p-1",
      session: withRole(sampleSession, "Planner"),
    }),
    read: c.read("person"),
    again: c.read("timer"),
    dataChanged: c.dataChanged,
  });
  t.after(() => home.close());
  assert.deepEqual(await c.asked(), ["person"]);
  c.minute();
  assert.deepEqual(await c.asked(), ["timer"]);
  c.write();
  assert.deepEqual(await c.asked(), ["timer"]);
  void home.refresh();
  assert.deepEqual(await c.asked(), ["person"]);
});

it("reads as the person when they ask while a timer's read is out", async (t) => {
  const c = clock(t);
  const monitor = createMonitor({
    reads: c.widgets("person"),
    again: c.widgets("timer"),
    filters: NONE,
  });
  t.after(() => monitor.close());
  await c.asked();
  c.minute();
  void monitor.retry("crew");
  await settle();
  assert.ok(c.all().includes("person crew"));
});
