import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FirstWeek } from "@hum/session";
import { memoryStore } from "../src/device.ts";
import type { FirstWeekApi } from "../src/first-week-api.ts";
import {
  createFirstWeekStore,
  firstWeekPanel,
} from "../src/home/first-week-store.ts";
import { firstWeek, SITE } from "./first-week-sample.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));
const six = ["data", "labels", "people", "pms", "close", "report"] as const;

function server(start: FirstWeek | null) {
  const calls: string[] = [];
  const world = {
    list: start,
    fail: null as "no_connection" | "server_error" | null,
    /** This read only: a 404, or a failure. */
    failRead: null as "not_found" | "no_connection" | null,
    calls,
    hold: null as Promise<void> | null,
  };
  const answer = <T>(value: T) => {
    if (world.fail === "no_connection")
      return { ok: false as const, error: { error: "no_connection" as const } };
    if (world.fail)
      return {
        ok: false as const,
        error: { error: "server_error" as const, status: 500 },
      };
    if (!world.list)
      return { ok: false as const, error: { error: "not_found" as const } };
    return { ok: true as const, value };
  };
  const write = async (install: string, name: string, change: () => void) => {
    calls.push(name);
    await world.hold;
    if (world.list && install !== world.list.install)
      return {
        ok: false as const,
        error: { error: "install_changed" as const },
      };
    const said = answer(undefined);
    if (said.ok) change();
    return said;
  };
  const api: FirstWeekApi = {
    async read() {
      calls.push("read");
      const list = world.list;
      const { failRead } = world;
      await world.hold;
      if (failRead) return { ok: false, error: { error: failRead } };
      return answer(list as FirstWeek);
    },
    skip: (install, step, skipped) =>
      write(install, `skip ${step} ${skipped}`, () => {
        if (!world.list) return;
        world.list = {
          ...world.list,
          steps: world.list.steps.map((each) =>
            each.step === step && each.known ? { ...each, skipped } : each,
          ) as FirstWeek["steps"],
        };
      }),
    setHidden: (install, hidden) =>
      write(install, `hidden ${hidden}`, () => {
        if (world.list) world.list = { ...world.list, hidden };
      }),
    completionSeen: (install) =>
      write(install, "seen", () => {
        if (world.list) world.list = { ...world.list, completion_seen: true };
      }),
    reportOpened: (install, site, report) =>
      write(
        install,
        `report ${site} ${typeof report === "string" ? report : report.own}`,
        () => {},
      ),
  };
  return { world, api };
}

async function opened(start: FirstWeek | null, kept = memoryStore()) {
  const { world, api } = server(start);
  const store = createFirstWeekStore({ api, kept, personId: "p1" });
  store.refresh();
  await settle();
  const panel = (site = SITE) => firstWeekPanel(store.current(), site);
  return { world, store, panel, kept };
}

describe("Your first week on Home (#1493)", () => {
  it("shows at the first site only, and to nobody without a list", async () => {
    const mine = await opened(firstWeek());
    assert.equal(mine.panel(), "list");
    assert.equal(mine.panel("another-site"), null);
    const other = await opened(null);
    assert.equal(other.panel(), null);
    // Another Admin's page doesn't keep asking after every save.
    other.store.dataChanged();
    await settle();
    assert.deepEqual(other.world.calls, ["read"]);
  });

  it("draws nothing for someone who may have no list until Hum answers", async () => {
    const { world, api } = server(firstWeek());
    world.fail = "server_error";
    const kept = memoryStore();
    const store = createFirstWeekStore({ api, kept, personId: "p1" });
    assert.equal(firstWeekPanel(store.current(), SITE), null);
    store.refresh();
    await settle();
    assert.equal(firstWeekPanel(store.current(), SITE), null);
  });

  it("holds the panel's place, and says it failed, where it showed before", async () => {
    const { kept } = await opened(firstWeek());
    const { world, api } = server(firstWeek());
    world.fail = "server_error";
    const store = createFirstWeekStore({ api, kept, personId: "p1" });
    assert.equal(firstWeekPanel(store.current(), SITE), "loading");
    store.refresh();
    await settle();
    assert.equal(firstWeekPanel(store.current(), SITE), "failed");
    world.fail = null;
    store.refresh();
    await settle();
    assert.equal(firstWeekPanel(store.current(), SITE), "list");
    // A second person on this browser isn't told there is a list.
    const second = createFirstWeekStore({ api, kept, personId: "p2" });
    assert.equal(firstWeekPanel(second.current(), SITE), null);
  });

  it("expects no panel once it is hidden", async () => {
    const { store, kept, world } = await opened(firstWeek());
    assert.equal(await store.setHidden(true), true);
    assert.equal(world.list?.hidden, true);
    const next = createFirstWeekStore({
      api: server(null).api,
      kept,
      personId: "p1",
    });
    assert.equal(firstWeekPanel(next.current(), SITE), null);
  });

  it("goes when the person loses the list", async () => {
    const { store, world, panel } = await opened(firstWeek());
    world.list = null;
    store.refresh();
    await settle();
    assert.equal(panel(), null);
    assert.equal(store.current().list, null);
  });

  it("skips at once, and takes it back when Hum refuses", async () => {
    const { store, world } = await opened(firstWeek());
    const skipped = () => {
      const labels = store.current().list?.steps[1];
      return labels?.known && labels.skipped;
    };
    const saving = store.skip("labels", true);
    assert.equal(skipped(), true);
    assert.equal(await saving, true);
    assert.equal(skipped(), true);
    world.fail = "server_error";
    const failing = store.skip("labels", false);
    assert.equal(skipped(), false);
    assert.equal(await failing, false);
    assert.equal(skipped(), true);
  });

  it("never lets an older read undo what was just pressed", async () => {
    const { store, world } = await opened(firstWeek());
    let release = () => {};
    world.hold = new Promise((resolve) => {
      release = resolve;
    });
    store.refresh();
    const saving = store.skip("labels", true);
    release();
    world.hold = null;
    await saving;
    await settle();
    const labels = store.current().list?.steps[1];
    assert.ok(labels?.known && labels.skipped);
  });

  it("sends every press in order, whatever a read in between answers", async () => {
    for (const failRead of ["not_found", "no_connection"] as const) {
      const { store, world } = await opened(firstWeek());
      let release = () => {};
      world.hold = new Promise((resolve) => {
        release = resolve;
      });
      // One read is on its way before the presses, and another is asked for among them.
      world.failRead = failRead;
      store.refresh();
      const presses = [
        store.skip("labels", true),
        store.skip("data", true),
        store.skip("labels", false),
      ];
      store.dataChanged();
      presses.push(store.setHidden(true));
      assert.equal(store.current().list?.hidden, true);
      // The next one waits for Hum's answer to this one.
      await settle();
      const sent = () => world.calls.filter((call) => call !== "read");
      assert.deepEqual(sent(), ["skip labels true"]);
      release();
      world.hold = null;
      assert.deepEqual(await Promise.all(presses), [true, true, true, true]);
      assert.deepEqual(
        sent(),
        [
          "skip labels true",
          "skip data true",
          "skip labels false",
          "hidden true",
        ],
        failRead,
      );
      const { counted } = await opened(world.list).then(({ store }) =>
        store.current(),
      );
      assert.deepEqual(counted, { done: 0, skipped: 1 });
      assert.equal(world.list?.hidden, true);
    }
  });

  it("shows what Hum has when only some presses were kept", async () => {
    const { store, world } = await opened(firstWeek());
    let release = () => {};
    world.hold = new Promise((resolve) => {
      release = resolve;
    });
    world.fail = "server_error";
    const presses = [store.skip("labels", true), store.skip("labels", false)];
    release();
    assert.deepEqual(await Promise.all(presses), [false, false]);
    const labels = store.current().list?.steps[1];
    assert.ok(labels?.known && !labels.skipped);
  });

  it("reads the list again after Hum was restored, and never repeats the press", async () => {
    const { store, world, panel } = await opened(firstWeek());
    const restored = firstWeek({
      install: "b".repeat(64),
      done: ["data"],
      skipped: ["people"],
    });
    world.list = restored;
    const presses = [store.skip("labels", true), store.setHidden(true)];
    assert.deepEqual(await Promise.all(presses), [false, false]);
    await settle();
    assert.deepEqual(world.calls, [
      "read",
      "skip labels true",
      "hidden true",
      "read",
    ]);
    assert.equal(world.list, restored);
    assert.deepEqual(store.current().list, restored);
    assert.equal(panel(), "list");
    // What they press now is on the list they see now.
    assert.equal(await store.skip("labels", true), true);
  });

  it("asks once when two parts of the page want the list together", async () => {
    const { world, api } = server(firstWeek());
    const store = createFirstWeekStore({
      api,
      kept: memoryStore(),
      personId: "p1",
    });
    store.refresh();
    store.refresh();
    await settle();
    assert.deepEqual(world.calls, ["read"]);
    // Something saved while a read is on its way needs another.
    store.refresh();
    store.dataChanged();
    await settle();
    assert.deepEqual(world.calls, ["read", "read", "read"]);
  });

  it("keeps the last count while one step can't be read", async () => {
    const { store, world } = await opened(
      firstWeek({ done: ["data"], skipped: ["labels"] }),
    );
    assert.deepEqual(store.current().counted, { done: 1, skipped: 1 });
    world.list = firstWeek({ done: ["data", "pms"], unknown: ["people"] });
    store.refresh();
    await settle();
    assert.deepEqual(store.current().counted, { done: 1, skipped: 1 });
  });

  it("keeps what it read when a later read fails, and says so", async () => {
    const { store, world, panel } = await opened(firstWeek());
    assert.equal(store.current().failed, false);
    world.fail = "no_connection";
    store.refresh();
    await settle();
    assert.equal(panel(), "list");
    assert.equal(store.current().failed, true);
  });

  it("shows the finished list once, until the person leaves Home", async () => {
    const { store, world, panel } = await opened(firstWeek({ done: six }));
    assert.equal(panel(), "list");
    assert.ok(!world.calls.includes("seen"));
    store.finishedShown();
    store.finishedShown();
    await settle();
    assert.equal(world.calls.filter((call) => call === "seen").length, 1);
    assert.equal(panel(), "list");
    store.leftHome();
    assert.equal(panel(), null);
    store.open();
    assert.equal(panel(), "list");
    store.leftHome();
    assert.equal(panel(), null);
  });

  it("tries again next time when Hum didn't keep that it was seen", async () => {
    const { store, world, panel } = await opened(firstWeek({ done: six }));
    world.fail = "server_error";
    store.finishedShown();
    await settle();
    assert.equal(panel(), "list");
    store.leftHome();
    assert.equal(panel(), "list");
  });

  it("never says an unfinished list was seen", async () => {
    const { store, world } = await opened(firstWeek({ done: ["data"] }));
    store.finishedShown();
    await settle();
    assert.ok(!world.calls.includes("seen"));
  });

  it("brings a hidden list back from the account menu", async () => {
    const { store, world, panel } = await opened(firstWeek({ hidden: true }));
    assert.equal(panel(), null);
    store.open();
    assert.equal(panel(), "list");
    await settle();
    assert.equal(world.list?.hidden, false);
    store.leftHome();
    assert.equal(panel(), "list");
  });

  it("says when it couldn't bring a hidden list back", async () => {
    const { store, world, panel } = await opened(firstWeek({ hidden: true }));
    world.fail = "no_connection";
    assert.equal(await store.open(), false);
    assert.equal(panel(), null);
    world.fail = null;
    assert.equal(await store.open(), true);
    assert.equal(panel(), "list");
    // Nothing to save for one that was never hidden.
    world.fail = "no_connection";
    assert.equal(await store.open(), true);
  });

  it("tells Hum a report was opened only while that step waits", async () => {
    const waiting = await opened(firstWeek());
    waiting.store.reportOpened(SITE, "r1");
    waiting.store.reportOpened("another-site", { own: "backlog" });
    await settle();
    assert.deepEqual(
      waiting.world.calls.filter((call) => call.startsWith("report")),
      [`report ${SITE} r1`],
    );
    for (const list of [null, firstWeek({ done: ["report"] })]) {
      const { store, world } = await opened(list);
      store.reportOpened(SITE, { own: "backlog" });
      await settle();
      assert.deepEqual(world.calls, ["read"]);
    }
  });
});
