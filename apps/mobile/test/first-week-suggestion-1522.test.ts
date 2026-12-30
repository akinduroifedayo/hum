import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import * as session from "@hum/session";
import { firstWeekApi } from "../src/first-week/api.ts";
import { openSource } from "../src/first-week/place.ts";
import type { Front } from "../src/first-week/store.ts";
import {
  aiNow,
  stillFits,
  suggestionLines,
} from "../src/first-week/suggestion.ts";
import {
  by,
  hum,
  OTHER_INSTALL,
  OTHER_SITE,
  open,
  phone,
  SERVER,
  SITE,
  settle,
  sourcesOf,
  suggestion,
  TZ,
  week,
} from "./first-week-samples-1517.ts";

const DAY = "2026-12-21T15:00:00.000Z";
const TODAY: Front = { place: "today", site: SITE };
const PAGE: Front = { place: "page", site: SITE };

/** The PMs are next, unless the labels are put back. */
const onPms = (
  pms: Partial<session.FirstWeekCounts["pms"]> = {},
  list: Parameters<typeof week>[1] = {},
) =>
  week(
    {
      data: { done: by(DAY) },
      labels: { skipped: true },
      people: { skipped: true },
      pms: { counts: pms },
    },
    list,
  );
const labels = () =>
  suggestion({
    step: "labels",
    fact: "assets_unlabelled",
    sources: sourcesOf("asset", ["BP-1", "K-2", "CH-1"]),
  });
const said = (value: session.FirstWeekSuggestion | null) =>
  ({ kind: "ok", value }) as const;

type App = ReturnType<typeof open>;
const shownBy = ({ store }: App) => {
  const now = store.suggestion.current();
  return now && now !== "waiting" ? now.suggestion : now;
};
const writtenBy = ({ store, now }: App) => {
  const shown = store.suggestion.current();
  assert.ok(shown && shown !== "waiting");
  return suggestionLines(shown, { timeZone: TZ, now }).written;
};
/** Whether any of the phone's files still has the suggestion. */
const savedIn = ({ files }: App) =>
  JSON.stringify([...files.files.values()].map((file) => [...file])).includes(
    "PM-0107",
  );
/** They look at another tab, then come back to Today. */
const visitAgain = async ({ store }: App) => {
  store.inFront(null);
  store.inFront(TODAY);
  await settle();
};
/** The app started again on the same phone, on Today. */
const restart = async (
  { files }: App,
  server: ReturnType<typeof hum>,
  change: Parameters<typeof open>[1] = {},
) => {
  const app = open(server, { files, ...change });
  app.store.siteOpened(SITE);
  app.store.inFront(TODAY);
  await settle();
  return app;
};

/** The app on Today, with the list read and Hum asked. */
async function today(
  list = onPms(),
  { files = phone(), front = TODAY as Front | null } = {},
) {
  const server = hum(list);
  server.holdAsks = true;
  const app = open(server, { files });
  app.store.siteOpened(SITE);
  app.store.inFront(front);
  await settle();
  const answer = (value: session.FirstWeekSuggestion | null = suggestion()) =>
    server.asks.at(-1)?.answer(said(value));
  return {
    server,
    app,
    store: app.store,
    answer,
    shown: () => shownBy(app),
  };
}
const after = async (ms: number) => {
  mock.timers.tick(ms);
  await settle();
};

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

describe("when the phone asks for a suggestion (#1522)", () => {
  it("asks once after the list is read, and shows the answer", async () => {
    const { server, answer, shown } = await today();
    assert.equal(server.asks.length, 1);
    assert.equal(shown(), null);
    await answer();
    assert.deepEqual(shown(), suggestion());
  });

  it("doesn't ask until the list is in front of the person", async () => {
    for (const front of [
      null,
      { place: "more", site: SITE },
      { place: "sheet", site: SITE },
      { place: "today", site: OTHER_SITE },
    ] as const) {
      const { server, store } = await today(onPms(), { front });
      assert.equal(server.asks.length, 0, JSON.stringify(front));
      store.siteOpened(SITE);
      store.inFront(TODAY);
      await settle();
      assert.equal(server.asks.length, 1);
    }
  });

  it("asks only about a step Hum has a fact for", async () => {
    const lists: [string, session.FirstWeek, number][] = [
      ["data", week(), 0],
      ["labels", week({ data: { done: by(DAY) } }), 1],
      [
        "labels, all labelled",
        week({
          data: { done: by(DAY) },
          labels: { counts: { labelled: 412 } },
        }),
        0,
      ],
      ["no PMs", onPms({ pms: 0, imported_off: 0 }), 0],
      ["PMs, all on", onPms({ on: 12, imported_off: 0 }), 0],
      ["a step before it isn't known", week({ data: "unknown" }), 0],
      ["hidden", onPms({}, { hidden: true }), 0],
    ];
    for (const [name, list, asks] of lists) {
      const { server } = await today(list, { front: PAGE });
      assert.equal(server.asks.length, asks, name);
    }
  });

  it("waits for a read that is on its way", async () => {
    const { server, store, app } = await today(onPms(), { front: null });
    let pass = () => {};
    server.readGate = new Promise((resolve) => {
      pass = resolve;
    });
    store.inFront(TODAY);
    store.homeShown(true);
    await settle();
    assert.equal(server.asks.length, 0);
    server.readGate = null;
    pass();
    await settle();
    assert.equal(server.asks.length, 1);
    assert.equal(app.store.state().failed, false);
  });

  it("waits for a choice that is on its way, and the read after it", async () => {
    const { server, store } = await today(
      week({ data: { done: by(DAY) }, people: { skipped: true } }),
    );
    assert.equal(server.asks.length, 1);
    let pass = () => {};
    server.gate = new Promise((resolve) => {
      pass = resolve;
    });
    store.skip("labels", true);
    assert.equal(server.asks[0]?.signal?.aborted, true);
    await settle();
    assert.equal(server.asks.length, 1, "Hum doesn't have the skip yet");
    server.gate = null;
    pass();
    await settle();
    assert.equal(server.calls.at(-1), "read");
    assert.equal(server.asks.length, 2);
  });

  it("reads the list again before it asks on a connection that is back", async () => {
    const { server, store } = await today(onPms(), { front: null });
    store.setOnline(false);
    store.inFront(TODAY);
    let pass = () => {};
    server.readGate = new Promise((resolve) => {
      pass = resolve;
    });
    store.setOnline(true);
    await settle();
    assert.equal(server.asks.length, 0, "the list may have changed");
    server.readGate = null;
    pass();
    await settle();
    assert.equal(server.asks.length, 1);
  });

  it("never asks about a list saved by an earlier run, until it is read again", async () => {
    const { app } = await today();
    app.store.close();
    const later = hum(onPms());
    later.fail.read = "no-connection";
    const again = open(later, { files: app.files, online: false });
    again.store.siteOpened(SITE);
    again.store.inFront(TODAY);
    await settle();
    assert.ok(again.store.state().list, "the saved list shows");
    assert.equal(again.store.suggestion.current(), null);
    again.store.setOnline(true);
    await settle();
    assert.equal(later.asks.length, 0, "the read failed");
    later.fail = {};
    again.store.refresh();
    await settle();
    assert.equal(later.asks.length, 1);
  });

  it("keeps it through idle syncs, rereads, and going between Today and the page", async () => {
    const { server, app, store, answer, shown } = await today();
    await answer();
    const words = shown();
    for (let at = 0; at < 3; at++) {
      await app.sync();
      await app.bring(["part"]);
      store.refresh();
      store.inFront(PAGE);
      await settle();
      store.inFront(TODAY);
      await settle();
    }
    assert.equal(server.asks.length, 1);
    assert.equal(shown(), words);
  });

  it("asks no second time in a visit after nothing, a refusal or a lost answer", async () => {
    for (const reply of [
      said(null),
      { kind: "refused", error: { error: "not_found" } },
      { kind: "refused", error: { error: "too_many_requests" } },
      { kind: "unreachable" },
    ] as const) {
      const { server, app, shown } = await today();
      await after(1_000);
      assert.equal(shown(), "waiting");
      await server.asks[0]?.answer(reply);
      assert.equal(shown(), null);
      app.store.refresh();
      await app.sync();
      await after(60_000);
      assert.equal(server.asks.length, 1);
      assert.deepEqual(app.lost, []);
      assert.equal(app.store.state().failed, false);
      assert.deepEqual(app.store.state().list, onPms());
    }
  });
});

describe("one request a visit (#1522)", () => {
  it("asks once, whatever syncs, rereads and reconnects a visit has", async () => {
    const { server, store, app, answer, shown } = await today();
    await answer();
    for (let at = 0; at < 10; at++) {
      store.inFront(at % 2 ? TODAY : PAGE);
      store.inFront({ place: "sheet", site: SITE });
      await app.bring(["part"]);
      store.refresh();
      await settle();
      assert.deepEqual(shown(), suggestion());
    }
    store.inFront(TODAY);
    await app.sync();
    assert.equal(server.asks.length, 1);
    await visitAgain(app);
    assert.equal(server.asks.length, 2);
    await app.back();
    assert.equal(server.asks.length, 3);
  });

  it("asks again about the same counts once the records or the connection changed", async () => {
    const { server, store, app, answer, shown } = await today();
    await answer();
    await app.bring(["asset"]);
    assert.equal(server.asks.length, 2);
    assert.deepEqual(shown(), suggestion(), "it stays while Hum checks");
    const renamed = suggestion({
      assets: suggestion().assets.map((each) => ({ ...each, name: "Kiln" })),
    });
    await answer(renamed);
    assert.deepEqual(shown(), renamed);
    store.setOnline(false);
    assert.deepEqual(shown(), renamed);
    store.setOnline(true);
    await settle();
    assert.equal(server.asks.length, 3);
    await answer(null);
    assert.equal(shown(), null, "switched off while the phone was away");
    assert.ok(!savedIn(app));
    await app.bring(["pm"]);
    assert.equal(server.asks.length, 4, "nothing to say may have changed too");
    await answer();
    assert.deepEqual(shown(), suggestion());
  });

  it("asks about a changed step or count once in a visit", async () => {
    const { server, app, answer, store } = await today();
    await answer();
    server.list = onPms({ pms: 13, imported_off: 13 });
    await app.bring(["pm"]);
    assert.equal(server.asks.length, 2);
    for (const skipped of [true, false, true, false]) {
      store.skip("pms", skipped);
      await settle();
    }
    assert.equal(server.asks.length, 2);
  });

  it("shows what it holds at once, with no bars, and asks behind it", async () => {
    const { server, app, answer, shown } = await today();
    await answer();
    await visitAgain(app);
    assert.equal(server.asks.length, 2);
    await after(1_000);
    assert.deepEqual(shown(), suggestion());
    const newer = suggestion({ written_at: "2026-12-30T14:20:00.000Z" });
    await answer(newer);
    assert.deepEqual(shown(), newer);
    const cold = await restart(app, hum(onPms()), { online: false });
    assert.deepEqual(shownBy(cold), newer);
  });
});

describe("which asks are the person's own (#1522)", () => {
  const kinds = ({ server }: { server: ReturnType<typeof hum> }) =>
    server.asks.map(({ automatic }) => automatic);

  it("counts opening the list, and no sync, reconnect or return to Hum", async () => {
    const world = await today();
    const { app, store, answer } = world;
    await answer();
    await app.bring(["asset"]);
    await answer();
    store.setOnline(false);
    store.setOnline(true);
    await settle();
    await answer();
    await app.back();
    await answer();
    assert.deepEqual(kinds(world), [false, true, true, true]);
    await visitAgain(app);
    assert.deepEqual(kinds(world).slice(4), [false]);
  });

  it("counts a list opened offline once it can first ask", async () => {
    const world = await today(onPms(), { front: null });
    world.store.setOnline(false);
    world.store.inFront(TODAY);
    world.store.setOnline(true);
    await settle();
    assert.deepEqual(kinds(world), [false]);
  });

  it("stays theirs through a sync that replaces it, but not a lost connection", async () => {
    const world = await today();
    await world.app.bring(["asset"]);
    assert.deepEqual(kinds(world), [false, false]);
    for (const _ of [1, 2, 3]) {
      world.store.setOnline(false);
      world.store.setOnline(true);
      await settle();
    }
    assert.deepEqual(kinds(world), [false, false, true, true, true]);
  });

  it("is over once the phone gave up on it", async () => {
    const world = await today();
    await after(3_000);
    await world.app.bring(["asset"]);
    assert.deepEqual(kinds(world), [false, true]);
  });
});

describe("a suggestion when their access changes (#1522)", () => {
  const admin = session.withRole(session.sampleSession, "Admin");
  const here = session.currentSite(admin);
  const siteAdmin = { ...admin, companyRole: null };
  const as = (roles: session.Role[]) => ({
    ...siteAdmin,
    rolesAt: { ...admin.rolesAt, [here.code]: roles },
  });
  async function there() {
    const server = hum(onPms({}, { site_id: here.id }));
    server.holdAsks = true;
    const app = open(server);
    app.store.signedInAs(as(["Admin"]));
    app.store.siteOpened(here.id);
    app.store.inFront({ place: "today", site: here.id });
    await settle();
    return { server, app, words: suggestion({ site_id: here.id }) };
  }

  it("replaces an answer on its way with one for the access they have now", async () => {
    const { server, app, words } = await there();
    app.store.signedInAs(as(["Admin", "Planner"]));
    await settle();
    assert.equal(server.asks.length, 2);
    assert.equal(server.asks[0]?.signal?.aborted, true);
    await server.asks[0]?.answer(said(words));
    assert.equal(shownBy(app), null);
    await server.asks[1]?.answer(said(words));
    assert.deepEqual(shownBy(app), words);
    app.store.signedInAs(as(["Admin", "Planner"]));
    await settle();
    assert.equal(server.asks.length, 2, "the same access asks nothing");
  });

  it("asks anew once a lost role is given back, and shows nothing from before", async () => {
    const { server, app, words } = await there();
    await server.asks[0]?.answer(said(words));
    const { list } = server;
    server.list = null;
    app.store.signedInAs(as(["Planner"]));
    await settle();
    assert.equal(shownBy(app), null);
    server.list = list;
    app.store.signedInAs(as(["Admin"]));
    await settle();
    assert.equal(shownBy(app), null);
    assert.equal(server.asks.length, 2);
    assert.equal(server.asks[1]?.automatic, true);
    await server.asks[1]?.answer(said(words));
    assert.deepEqual(shownBy(app), words);
  });
});

describe("how long the phone waits (#1522)", () => {
  it("shows bars after a moment, gives up at three seconds, and asks again next visit", async () => {
    const { server, app, answer, shown } = await today();
    await after(299);
    assert.equal(shown(), null);
    await after(1);
    assert.equal(shown(), "waiting");
    await after(2_699);
    assert.equal(shown(), "waiting");
    await after(1);
    assert.equal(shown(), null);
    assert.equal(server.asks[0]?.signal?.aborted, true);
    await answer();
    assert.equal(shown(), null, "a late answer never moves the page");
    assert.ok(!savedIn(app));
    await after(60_000);
    assert.equal(server.asks.length, 1);
    await visitAgain(app);
    assert.equal(server.asks.length, 2);
    await answer();
    assert.deepEqual(shown(), suggestion());
  });

  it("drops an answer that lands late because the phone slept", async () => {
    const { app, answer, shown } = await today();
    app.now += 3_000;
    await answer();
    assert.equal(shown(), null);
    assert.ok(!savedIn(app));
  });

  it("leaves no timer behind an answer", async () => {
    const { answer, shown, store } = await today();
    await answer();
    let changes = 0;
    store.suggestion.subscribe(() => changes++);
    await after(60_000);
    assert.equal(changes, 0);
    assert.deepEqual(shown(), suggestion());
  });

  it("never holds up the list, nor redraws what shows only the list", async () => {
    const { server, store, answer } = await today();
    let redraws = 0;
    store.subscribe(() => redraws++);
    await after(300);
    await answer();
    assert.equal(redraws, 0);
    assert.equal(server.reads(), 1);
  });
});

describe("a suggestion this phone holds (#1522)", () => {
  it("shows offline and after an offline restart, with when it was written and fetched, and asks nothing", async () => {
    const { server, app, answer } = await today();
    app.now = Date.parse("2026-12-30T14:15:00.000Z");
    await visitAgain(app);
    await answer();
    assert.equal(writtenBy(app), "Today, 07:58");
    app.store.setOnline(false);
    const calls = [server.calls.length, server.asks.length];
    const both = "Written today, 07:58. Fetched today, 08:15";
    assert.equal(writtenBy(app), both);
    await visitAgain(app);
    await app.back();
    const cold = await restart(app, server, { online: false });
    cold.now = app.now;
    assert.deepEqual(shownBy(cold), suggestion());
    assert.equal(writtenBy(cold), both);
    cold.now += 24 * 60 * 60 * 1_000;
    assert.equal(
      writtenBy(cold),
      "Written Wed 30 Dec, 07:58. Fetched Wed 30 Dec, 08:15",
    );
    await visitAgain(cold);
    cold.store.refresh();
    await after(60_000);
    assert.deepEqual([server.calls.length, server.asks.length], calls);
  });

  it("goes with a step skipped or a list hidden offline, and comes back with it", async () => {
    const { app, answer, store, shown } = await today();
    await answer();
    store.setOnline(false);
    for (const [away, back] of [
      [() => store.skip("pms", true), () => store.skip("pms", false)],
      [() => store.skip("labels", false), () => store.skip("labels", true)],
      [() => store.setHidden(true), () => store.setHidden(false)],
    ] as const) {
      away();
      assert.equal(shown(), null);
      back();
      assert.deepEqual(shown(), suggestion());
    }
    assert.ok(savedIn(app));
  });

  it("isn't touched by what a sync brings for another site", async () => {
    const { app, answer, store, shown } = await today();
    store.pulled([{ site: OTHER_SITE, tables: ["pm"] }]);
    await answer();
    store.inFront(null);
    store.pulled([{ site: OTHER_SITE, tables: ["pm"] }]);
    store.setOnline(false);
    store.inFront(TODAY);
    assert.deepEqual(shown(), suggestion());
    assert.ok(savedIn(app));
  });

  it("waits for the list where a sync changed what the steps count", async () => {
    const { server, app, answer, store, shown } = await today();
    await answer();
    store.inFront(null);
    store.pulled([{ site: OTHER_SITE, tables: ["pm"] }]);
    store.pulled([{ site: SITE, tables: ["part"] }]);
    store.setOnline(false);
    store.inFront(TODAY);
    assert.deepEqual(shown(), suggestion());
    store.inFront(null);
    store.setOnline(true);
    await settle();
    store.pulled([{ site: SITE, tables: ["pm"] }]);
    store.setOnline(false);
    store.inFront(TODAY);
    assert.equal(shown(), null);
    const cold = await restart(app, server, { online: false });
    assert.equal(shownBy(cold), null);
    cold.store.setOnline(true);
    await settle();
    assert.deepEqual(shownBy(cold), suggestion(), "the counts are the same");
  });

  it("waits for a list read after the sync, not one already on its way", async () => {
    const { server, app, answer, store, shown } = await today();
    await answer();
    let pass = () => {};
    server.readGate = new Promise((done) => {
      pass = done;
    });
    store.inFront(null);
    store.inFront(TODAY);
    store.inFront(null);
    store.pulled([{ site: SITE, tables: ["pm"] }]);
    pass();
    await settle();
    store.setOnline(false);
    store.inFront(TODAY);
    assert.equal(shown(), null);
    assert.ok(savedIn(app), "the counts may be the same");
  });

  it("waits for the list where a sync came while Hum answered", async () => {
    const { answer, store, shown } = await today();
    store.inFront(null);
    store.pulled([{ site: SITE, tables: ["pm"] }]);
    await answer();
    store.setOnline(false);
    store.inFront(TODAY);
    assert.equal(shown(), null);
  });

  it("drops a request the connection cut off, and asks again once it is back", async () => {
    const { server, app, answer, store, shown } = await today();
    await after(1_000);
    store.setOnline(false);
    assert.equal(server.asks[0]?.signal?.aborted, true);
    await answer();
    assert.equal(shown(), null);
    assert.ok(!savedIn(app));
    store.setOnline(true);
    await settle();
    assert.equal(server.asks.length, 2);
    await answer();
    assert.deepEqual(shown(), suggestion());
  });

  it("isn't saved by an answer that beats the app to signing out", async () => {
    const { app, answer } = await today();
    app.files.shelf.forgetList(SERVER, "p-ana");
    await answer();
    assert.ok(!savedIn(app));
  });

  it("stays under the reader's eyes until the read a sync brings", async () => {
    const { server, answer, store, shown } = await today();
    await answer();
    store.pulled([{ site: SITE, tables: ["pm"] }]);
    assert.deepEqual(shown(), suggestion());
    server.fail.read = "no-connection";
    store.synced();
    await settle();
    assert.equal(shown(), null);
  });

  const lost: [
    string,
    Parameters<ReturnType<typeof hum>["asks"][0]["answer"]>[0],
  ][] = [["lost", { kind: "unreachable" }]];
  for (const [what, reply] of lost)
    it(`stays for offline alone when the next answer is ${what}`, async () => {
      const { server, app, answer, shown } = await today();
      await answer();
      await visitAgain(app);
      await server.asks[1]?.answer(reply);
      assert.equal(shown(), null, "nothing says it is still so");
      app.store.setOnline(false);
      assert.deepEqual(shown(), suggestion());
      assert.match(writtenBy(app), /^Written/);
      assert.ok(savedIn(app));
    });

  it("stays for offline when the next answer takes too long, or its list can't be read", async () => {
    const { server, app, answer, shown } = await today();
    await answer();
    await visitAgain(app);
    await after(3_000);
    assert.equal(shown(), null);
    await answer(null);
    assert.ok(savedIn(app));
    server.fail.read = "no-connection";
    await visitAgain(app);
    assert.deepEqual(shown(), suggestion());
    assert.match(writtenBy(app), /^Written/);
    assert.ok(savedIn(app));
  });

  it("is another person's own, on the same phone", async () => {
    const { app, answer } = await today();
    await answer();
    assert.ok(savedIn(app));
    app.store.close();
    const theirs = hum(onPms());
    const ben = await restart(app, theirs, { person: "p-ben" });
    assert.equal(shownBy(ben), null);
    ben.store.setOnline(false);
    assert.equal(shownBy(ben), null);
  });

  it("changes nothing in Hum, asked, shown or gone", async () => {
    const { server, app, answer } = await today();
    await after(300);
    await answer();
    await app.back();
    app.store.setOnline(false);
    await app.sync();
    assert.deepEqual(server.writes(), []);
  });
});

describe("when a suggestion leaves the phone (#1522)", () => {
  type Open = Awaited<ReturnType<typeof today>>;
  const admin = session.withRole(session.sampleSession, "Admin");
  const here = session.currentSite(admin);
  const reread =
    (change: (server: Open["server"]) => void) =>
    async ({ server, app }: Open) => {
      change(server);
      app.store.refresh();
      await settle();
    };
  const next =
    (reply: Parameters<Open["server"]["asks"][0]["answer"]>[0]) =>
    async ({ server, app }: Open) => {
      await visitAgain(app);
      await server.asks.at(-1)?.answer(reply);
    };
  const refused = (error: string) =>
    next({ kind: "refused", error: { error } });
  const ends: [string, (open: Open) => unknown][] = [
    [
      "they sign out",
      ({ app }) => {
        app.files.shelf.forgetList(SERVER, "p-ana");
        app.store.close();
      },
    ],
    [
      "they are no longer an Admin there",
      ({ store }) => store.signedInAs({ ...admin, companyRole: null }),
    ],
    ["they open another site", ({ store }) => store.siteOpened(OTHER_SITE)],
    [
      "the list is another Hum's",
      reread((server) => {
        server.list = onPms({}, { install: OTHER_INSTALL });
      }),
    ],
    [
      "the list is another site's",
      reread((server) => {
        server.list = onPms({}, { site_id: OTHER_SITE });
      }),
    ],
    [
      "another step is next",
      reread((server) => {
        server.list = week({ data: { done: by(DAY) } });
      }),
    ],
    [
      "the counts changed",
      reread((server) => {
        server.list = onPms({ pms: 13, imported_off: 13 });
      }),
    ],
    [
      "they have no list now",
      reread((server) => {
        server.list = null;
      }),
    ],
    [
      "the list's read says they are signed out",
      reread((server) => {
        server.fail.read = "session_ended";
      }),
    ],
    [
      "a skip sent says they are signed out",
      async ({ server, store }) => {
        server.fail.write = "signed_out";
        store.skip("labels", false);
        await settle();
      },
    ],
    ["there is nothing to say now", next(said(null))],
    ["the answer is about another step", next(said(labels()))],
    [
      "the answer is about another site",
      next(said(suggestion({ site_id: OTHER_SITE }))),
    ],
    ["Hum answers 401", refused("signed_out")],
    ["Hum answers that the session ended", refused("session_ended")],
    ["Hum answers 404", refused("not_found")],
    ["Hum fails", refused("failed")],
    ["Hum refuses for now", refused("too_many_requests")],
    [
      "only this feature is off",
      ({ store }) =>
        store.aiRead({ site: SITE, suggestions: false, askHum: true }),
    ],
    [
      "AI is off",
      ({ store }) =>
        store.aiRead({ site: SITE, suggestions: false, askHum: false }),
    ],
  ];
  for (const [when, end] of ends) {
    it(`goes from the screen and the file when ${when}`, async () => {
      const open = await today();
      await open.answer();
      assert.ok(savedIn(open.app));
      await end(open);
      await settle();
      assert.equal(open.shown(), null);
      assert.ok(!savedIn(open.app));
      const cold = await restart(open.app, open.server, { online: false });
      assert.equal(shownBy(cold), null);
    });

    it(`takes no answer that was on its way when ${when}`, async () => {
      const open = await today();
      await after(1_000);
      await end(open);
      await settle();
      await open.server.asks[0]?.answer(said(suggestion()));
      assert.equal(open.shown() === "waiting" ? null : open.shown(), null);
      assert.ok(!savedIn(open.app));
    });
  }

  it("keeps it for an Admin whose other roles changed", async () => {
    const list = onPms({}, { site_id: here.id });
    const server = hum(list);
    server.holdAsks = true;
    const app = open(server);
    app.store.signedInAs({ ...admin, companyRole: null });
    app.store.siteOpened(here.id);
    app.store.inFront({ place: "today", site: here.id });
    await settle();
    await server.asks[0]?.answer(said(suggestion({ site_id: here.id })));
    app.store.signedInAs({
      ...admin,
      companyRole: null,
      rolesAt: { ...admin.rolesAt, [here.code]: ["Admin", "Planner"] },
    });
    assert.ok(savedIn(app));
    app.store.signedInAs({
      ...admin,
      companyRole: null,
      rolesAt: { [here.code]: ["Planner"] },
    });
    assert.equal(shownBy(app), null);
    assert.ok(!savedIn(app));
  });

  it("asks nothing while the phone knows the feature is off", async () => {
    const { server, app, store } = await today(onPms(), { front: null });
    store.aiRead({ site: SITE, suggestions: false, askHum: true });
    await visitAgain(app);
    assert.equal(server.asks.length, 0);
    store.aiRead({ site: SITE, suggestions: true, askHum: true });
    await visitAgain(app);
    assert.equal(server.asks.length, 1);
  });

  it("stays off when the app comes back, until AI settings say it is on", async () => {
    const { server, app, store, answer } = await today();
    await answer();
    store.aiRead({ site: SITE, suggestions: false, askHum: true });
    for (const reply of [
      { kind: "unreachable" },
      { kind: "refused", error: { error: "forbidden" } },
      {
        kind: "ok",
        value: { site: SITE, suggestions: false, askHum: true },
      },
      {
        kind: "ok",
        value: { site: OTHER_SITE, suggestions: true, askHum: true },
      },
    ] as const) {
      server.ai = async () => reply;
      await app.back();
      await visitAgain(app);
      assert.equal(server.asks.length, 1, JSON.stringify(reply));
    }
    assert.equal(server.aiReads, 4);
    store.setOnline(false);
    await app.back();
    assert.equal(server.aiReads, 4, "nothing is read offline");
    store.setOnline(true);
    await settle();
    assert.equal(server.asks.length, 1);
    const on = { site: SITE, suggestions: true, askHum: true };
    server.ai = async () => ({ kind: "ok", value: on });
    await app.back();
    assert.equal(server.asks.length, 2);
  });

  it("takes no older word from AI settings over a newer one", async () => {
    const { server, app, store } = await today(onPms(), { front: null });
    store.aiRead({ site: SITE, suggestions: false, askHum: true });
    let reply = () => {};
    server.ai = () =>
      new Promise((resolve) => {
        reply = () =>
          resolve({
            kind: "ok",
            value: { site: SITE, suggestions: true, askHum: true },
          });
      });
    await app.back();
    store.aiRead({ site: SITE, suggestions: false, askHum: false });
    reply();
    await visitAgain(app);
    assert.equal(server.asks.length, 0);
    assert.equal(store.askHumAt(SITE), false);
  });

  it("knows it is off only at the site AI settings spoke of", async () => {
    const { server, app, store } = await today(onPms(), { front: null });
    store.siteOpened(OTHER_SITE);
    store.aiRead({ site: OTHER_SITE, suggestions: false, askHum: false });
    store.siteOpened(SITE);
    await visitAgain(app);
    assert.equal(server.asks.length, 1);
  });
});

describe("whether Ask Hum is on, as this phone last knew (#1522)", () => {
  const on = async () => {
    const world = await today();
    world.store.askHumRead(SITE, true);
    return world;
  };

  it("isn't known until Hum says so, and is kept through an offline restart", async () => {
    const { store } = await today();
    assert.equal(store.askHumAt(SITE), false);
    const { app, server } = await on();
    const cold = await restart(app, server, { online: false });
    assert.equal(cold.store.askHumAt(SITE), true);
    assert.equal(cold.store.askHumAt(OTHER_SITE), false);
    const ben = await restart(app, server, { person: "p-ben", online: false });
    assert.equal(ben.store.askHumAt(SITE), false);
  });

  it("redraws the page, once, when it changes", async () => {
    const { store } = await today();
    let redraws = 0;
    store.subscribe(() => redraws++);
    store.askHumRead(SITE, true);
    store.askHumRead(SITE, true);
    assert.equal(redraws, 1);
  });

  it("stays when only the suggestions are off", async () => {
    const { store } = await on();
    store.aiRead({ site: SITE, suggestions: false, askHum: true });
    assert.equal(store.askHumAt(SITE), true);
  });

  const admin = session.withRole(session.sampleSession, "Admin");
  const ends: [string, (world: Awaited<ReturnType<typeof on>>) => unknown][] = [
    ["Hum says it is off", ({ store }) => store.askHumRead(SITE, false)],
    [
      "AI settings say it is off",
      ({ store }) =>
        store.aiRead({ site: SITE, suggestions: true, askHum: false }),
    ],
    ["they open another site", ({ store }) => store.siteOpened(OTHER_SITE)],
    [
      "they are no longer an Admin there",
      ({ store }) => store.signedInAs({ ...admin, companyRole: null }),
    ],
    [
      "they have no list now",
      async ({ server, app }) => {
        server.list = null;
        await app.back();
      },
    ],
    [
      "the list is another Hum's",
      async ({ server, app }) => {
        server.list = onPms({}, { install: OTHER_INSTALL });
        await app.back();
      },
    ],
    [
      "they sign out",
      ({ app, store }) => {
        app.files.shelf.forgetList(SERVER, "p-ana");
        store.close();
      },
    ],
  ];
  for (const [when, end] of ends)
    it(`is forgotten when ${when}`, async () => {
      const world = await on();
      await end(world);
      const cold = await restart(world.app, world.server, { online: false });
      assert.equal(cold.store.askHumAt(SITE), false);
    });
});

describe("the suggestion's words and links (#1522)", () => {
  const at = (now: string) => ({ timeZone: TZ, now: Date.parse(now) });

  const fetched = (
    value: session.FirstWeekSuggestion,
    fetchedAt = "2026-12-30T13:58:20.000Z",
  ) => ({ suggestion: value, fetchedAt: Date.parse(fetchedAt), old: false });

  it("has Hum's own words, how many more, and the site's time", () => {
    const now = at("2026-12-30T20:00:00.000Z");
    assert.deepEqual(suggestionLines(fetched(suggestion()), now), {
      text: session.firstWeekSuggestionText(suggestion()),
      more: "and 9 more",
      written: "Today, 07:58",
    });
    assert.equal(
      suggestionLines(fetched(suggestion()), at("2026-12-31T20:00:00.000Z"))
        .written,
      "Wed 30 Dec, 07:58",
    );
    assert.equal(
      suggestionLines(fetched(suggestion({ total: 3 })), now).more,
      null,
    );
  });

  it("says once when it was written and fetched in the same minute", () => {
    const old = { ...fetched(suggestion()), old: true };
    assert.equal(
      suggestionLines(old, at("2026-12-30T20:00:00.000Z")).written,
      "Written and fetched today, 07:58",
    );
    assert.equal(
      suggestionLines(old, at("2026-12-31T20:00:00.000Z")).written,
      "Written and fetched Wed 30 Dec, 07:58",
    );
  });

  it("reads what each AI switch means from AI settings", () => {
    const view = (
      kind: "ready" | "off",
      features: Partial<session.AiSettingsView["features"]>,
    ) =>
      aiNow({
        site_id: SITE,
        status: { kind } as session.AiSettingsView["status"],
        features: {
          ask_hum: true,
          ...features,
        } as session.AiSettingsView["features"],
      });
    const now = (suggestions: boolean, askHum: boolean) => ({
      site: SITE,
      suggestions,
      askHum,
    });
    assert.deepEqual(view("ready", {}), now(false, true));
    const enabled = { first_week_suggestions: true };
    assert.deepEqual(view("ready", enabled), now(true, true));
    assert.deepEqual(view("off", enabled), now(false, false));
    assert.deepEqual(
      view("ready", { ...enabled, ask_hum: false }),
      now(true, false),
    );
    assert.deepEqual(
      view("ready", { first_week_suggestions: false }),
      now(false, true),
    );
  });

  it("is unsure once this phone has unsent changes to what it counts", () => {
    const asset = (code: string, sync: "queued" | "synced") => ({
      id: suggestion().assets.find((each) => each.code === code)?.id ?? code,
      sync,
    });
    assert.equal(stillFits(suggestion(), [asset("BP-1", "synced")]), true);
    assert.equal(stillFits(suggestion(), [asset("BP-1", "queued")]), false);
    assert.equal(stillFits(suggestion(), [asset("P-9", "queued")]), true);
    assert.equal(stillFits(labels(), [asset("P-9", "queued")]), false);
  });

  it("opens what this phone holds, and says so of what it doesn't", () => {
    const did: string[] = [];
    const go = (held: boolean, source: session.FirstWeekSuggestion) =>
      openSource(
        source.sources[0] as session.FirstWeekSuggestion["sources"][number],
        {
          holdsAsset: () => held,
          holdsPm: () => held,
          asset: (id) => did.push(`asset ${id}`),
          pm: (id) => did.push(`pm ${id}`),
          missing: (code) => did.push(`no ${code}`),
        },
      );
    go(true, suggestion());
    go(true, labels());
    go(false, suggestion());
    go(false, labels());
    assert.deepEqual(did, [
      `pm ${suggestion().sources[0]?.id}`,
      `asset ${labels().sources[0]?.id}`,
      "no PM-0107",
      "no BP-1",
    ]);
  });

  it("reads whether each feature is on without its settings page", async () => {
    let path = "";
    const api = firstWeekApi(SERVER, "token-1", {
      fetch: async (url) => {
        path = url.slice(SERVER.length);
        const row = (feature: string, on: boolean) => ({
          feature,
          on,
          kept: null,
        });
        const features = [row("ask_hum", true), row("pm_drafts", true)];
        return new Response(JSON.stringify({ features }));
      },
    });
    assert.deepEqual(await api.ai(SITE), {
      kind: "ok",
      value: { site: SITE, suggestions: false, askHum: true },
    });
    assert.equal(
      path,
      `/api/sites/${SITE}/ai-acceptance?features=import_matching,rule_drafts,first_week_suggestions,approver_brief`,
    );
  });

  it("marks only an automatic ask as one", async () => {
    const marks: (string | null)[] = [];
    const api = firstWeekApi(SERVER, "token-1", {
      fetch: async (_url, init) => {
        marks.push(new Headers(init.headers).get("x-hum-automatic-read"));
        return new Response(JSON.stringify({ suggestion: null }));
      },
    });
    await api.suggest();
    await api.suggest(undefined, true);
    assert.deepEqual(marks, [null, "1"]);
  });

  it("asks #1500's route with nothing but who is asking", async () => {
    const asked: [string, string, unknown][] = [];
    let reply: [number, unknown] = [200, { suggestion: null }];
    const api = firstWeekApi(SERVER, "token-1", {
      fetch: async (url, init) => {
        if (init.signal?.aborted) throw new Error("aborted");
        asked.push([
          init.method ?? "",
          url.slice(SERVER.length),
          JSON.parse(String(init.body)),
        ]);
        return new Response(JSON.stringify(reply[1]), { status: reply[0] });
      },
    });
    assert.deepEqual(await api.suggest(), said(null));
    const real = suggestion({
      assets: suggestion().assets.map((each) => ({ ...each, id: SITE })),
      sources: suggestion().sources.map((each) => ({ ...each, id: SITE })),
    });
    reply = [200, { suggestion: real }];
    assert.deepEqual(await api.suggest(), said(real));
    reply = [200, { suggestion: { ...real, step: "labels" } }];
    assert.deepEqual(await api.suggest(), said(null));
    reply = [200, "not Hum"];
    assert.equal((await api.suggest()).kind, "unreachable");
    reply = [503, null];
    assert.equal((await api.suggest()).kind, "refused");
    reply = [404, { error: "not_found" }];
    assert.equal((await api.suggest()).kind, "refused");
    assert.equal((await api.suggest(AbortSignal.abort())).kind, "unreachable");
    assert.deepEqual(
      asked,
      Array(6).fill(["POST", "/api/first-week/suggestion", {}]),
    );
  });
});
