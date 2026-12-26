import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import * as session from "@hum/session";
import { firstWeekApi } from "../src/first-week/api.ts";
import { openSource } from "../src/first-week/place.ts";
import type { Front } from "../src/first-week/store.ts";
import { suggestionLines } from "../src/first-week/suggestion.ts";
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
    sources: ["BP-1", "K-2", "CH-1"].map((code) => ({
      kind: "asset",
      id: `id-${code}`,
      code,
    })),
  });
const said = (value: session.FirstWeekSuggestion | null) =>
  ({ kind: "ok", value }) as const;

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
    shown: () => app.store.suggestion.current(),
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
    const { server, store } = await today();
    store.setOnline(false);
    let pass = () => {};
    server.readGate = new Promise((resolve) => {
      pass = resolve;
    });
    store.setOnline(true);
    await settle();
    assert.equal(server.asks.length, 1, "the list may have changed");
    server.readGate = null;
    pass();
    await settle();
    assert.equal(server.asks.length, 2);
  });

  it("never asks about a list saved by an earlier run, until it is read again", async () => {
    const { app, answer } = await today();
    await answer();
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
      await app.bring(["asset", "pm"]);
      await app.back();
      store.inFront(PAGE);
      await settle();
      store.inFront(null);
      store.inFront(TODAY);
      await settle();
    }
    assert.equal(server.asks.length, 1);
    assert.equal(shown(), words);
  });

  it("asks no second time after nothing, a refusal or a lost answer", async () => {
    for (const reply of [
      said(null),
      { kind: "refused", error: { error: "not_found" } },
      { kind: "refused", error: { error: "signed_out" } },
      { kind: "refused", error: { error: "too_many_requests" } },
      { kind: "unreachable" },
    ] as const) {
      const { server, app, shown } = await today();
      await after(1_000);
      assert.equal(shown(), "waiting");
      await server.asks[0]?.answer(reply);
      assert.equal(shown(), null);
      await app.back();
      await after(60_000);
      assert.equal(server.asks.length, 1);
      assert.deepEqual(app.lost, []);
      assert.equal(app.store.state().failed, false);
      assert.deepEqual(app.store.state().list, onPms());
    }
  });
});

describe("how long the phone waits (#1522)", () => {
  it("shows bars after a moment, and gives up after three seconds", async () => {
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
    await app.back();
    assert.equal(server.asks.length, 1);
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

describe("when a suggestion goes (#1522)", () => {
  type Open = Awaited<ReturnType<typeof today>>;
  const admin = session.withRole(session.sampleSession, "Admin");
  const here = session.currentSite(admin);
  const ends: [string, (open: Open) => unknown, asksAgain: boolean][] = [
    ["the step is skipped", ({ store }) => store.skip("pms", true), false],
    [
      "an earlier step is put back",
      ({ store }) => store.skip("labels", false),
      true,
    ],
    ["the list is hidden", ({ store }) => store.setHidden(true), false],
    ["the connection goes", ({ store }) => store.setOnline(false), false],
    [
      "the list can't be read",
      ({ server, app }) => {
        server.fail.read = "no-connection";
        return app.back();
      },
      false,
    ],
    [
      "the counts change",
      ({ server, app }) => {
        server.list = onPms({ pms: 13, imported_off: 13 });
        return app.back();
      },
      true,
    ],
    [
      "the list is another Hum's",
      ({ server, app }) => {
        server.list = onPms({}, { install: OTHER_INSTALL });
        return app.back();
      },
      true,
    ],
    [
      "the list is another site's",
      ({ server, app }) => {
        server.list = onPms({}, { site_id: OTHER_SITE });
        return app.back();
      },
      false,
    ],
    [
      "the person opens another site",
      ({ store }) => store.siteOpened(OTHER_SITE),
      false,
    ],
    [
      "Hum says they have no list now",
      ({ server, app }) => {
        server.list = null;
        return app.back();
      },
      false,
    ],
    ["they sign out", ({ store }) => store.close(), false],
  ];
  for (const [when, end, asksAgain] of ends)
    it(`goes when ${when}, asked or shown`, async () => {
      const asked = await today();
      await after(1_000);
      await end(asked);
      await settle();
      assert.equal(asked.server.asks[0]?.signal?.aborted, true);
      assert.equal(asked.shown(), null);
      await asked.server.asks[0]?.answer(said(suggestion()));
      assert.equal(asked.shown(), null);
      assert.equal(asked.server.asks.length, asksAgain ? 2 : 1);

      const shown = await today();
      await shown.answer();
      await end(shown);
      await settle();
      assert.equal(shown.shown(), null);
    });

  it("goes when the person stops being an Admin while Hum answers", async () => {
    const list = onPms({}, { site_id: here.id });
    const server = hum(list);
    server.holdAsks = true;
    const app = open(server);
    app.store.signedInAs({ ...admin, companyRole: null });
    app.store.siteOpened(here.id);
    app.store.inFront({ place: "today", site: here.id });
    await settle();
    assert.equal(server.asks.length, 1);
    app.store.signedInAs({
      ...admin,
      companyRole: null,
      rolesAt: { [here.code]: ["Planner"] },
    });
    assert.equal(server.asks[0]?.signal?.aborted, true);
    await server.asks[0]?.answer(said(suggestion({ site_id: here.id })));
    assert.equal(app.store.suggestion.current(), null);
    assert.equal(server.asks.length, 1);
  });

  it("asks again for a list shown again, a step put back, or a connection back", async () => {
    const back: [(open: Open) => unknown, (open: Open) => unknown][] = [
      [
        ({ store }) => store.setHidden(true),
        ({ store }) => store.setHidden(false),
      ],
      [
        ({ store }) => store.skip("pms", true),
        ({ store }) => store.skip("pms", false),
      ],
      [
        ({ store }) => store.setOnline(false),
        ({ store }) => store.setOnline(true),
      ],
      [
        ({ store }) => store.siteOpened(OTHER_SITE),
        ({ store }) => {
          store.inFront(null);
          store.siteOpened(SITE);
          store.inFront(PAGE);
        },
      ],
    ];
    for (const [leave, come] of back) {
      const world = await today(onPms(), { front: PAGE });
      await world.answer();
      leave(world);
      await settle();
      assert.equal(world.shown(), null);
      come(world);
      await settle();
      assert.equal(world.server.asks.length, 2);
      await world.answer();
      assert.deepEqual(world.shown(), suggestion());
    }
  });

  it("takes only an answer about this site and step", async () => {
    for (const wrong of [labels(), suggestion({ site_id: OTHER_SITE })]) {
      const { answer, shown } = await today();
      await answer(wrong);
      assert.equal(shown(), null);
    }
  });

  it("is another person's own, and none is kept on the phone", async () => {
    const { app, answer } = await today();
    await answer();
    const files = JSON.stringify(
      [...app.files.files.values()].map((file) => [...file]),
    );
    assert.ok(!files.includes("PM-0107"));
    assert.ok(!files.includes("BP-1"));
    app.store.close();
    const theirs = hum(onPms());
    theirs.holdAsks = true;
    const ben = open(theirs, { files: app.files, person: "p-ben" });
    ben.store.siteOpened(SITE);
    ben.store.inFront(TODAY);
    await settle();
    assert.equal(ben.store.suggestion.current(), null);
    assert.equal(theirs.asks.length, 1);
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

describe("the suggestion's words and links (#1522)", () => {
  const at = (now: string) => ({ timeZone: TZ, now: Date.parse(now) });

  it("has Hum's own words, how many more, and the site's time", () => {
    const lines = suggestionLines(suggestion(), at("2026-12-30T20:00:00.000Z"));
    assert.deepEqual(lines, {
      text: session.firstWeekSuggestionText(suggestion()),
      more: "and 9 more",
      written: "Today, 07:58",
    });
    assert.equal(
      suggestionLines(suggestion(), at("2026-12-31T20:00:00.000Z")).written,
      "Wed 30 Dec, 07:58",
    );
    assert.equal(
      suggestionLines(suggestion({ total: 3 }), at("2026-12-30T20:00:00.000Z"))
        .more,
      null,
    );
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
      "pm id-PM-0107",
      "asset id-BP-1",
      "no PM-0107",
      "no BP-1",
    ]);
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
    assert.equal((await api.suggest()).kind, "unreachable");
    reply = [404, { error: "not_found" }];
    assert.equal((await api.suggest()).kind, "refused");
    assert.equal((await api.suggest(AbortSignal.abort())).kind, "unreachable");
    assert.deepEqual(
      asked,
      Array(4).fill(["POST", "/api/first-week/suggestion", {}]),
    );
  });
});
