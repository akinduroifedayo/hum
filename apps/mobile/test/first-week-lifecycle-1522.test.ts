import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import * as session from "@hum/session";
import { type FirstWeekApi, firstWeekApi } from "../src/first-week/api.ts";
import type { AiNow } from "../src/first-week/suggestion.ts";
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
  week,
} from "./first-week-samples-1517.ts";

const TODAY = { place: "today", site: SITE } as const;
const DAY = "2026-12-21T15:00:00.000Z";
/** The PMs are next, which Hum has a fact for. */
const onPms = (list: Parameters<typeof week>[1] = {}) =>
  week(
    {
      data: { done: by(DAY) },
      labels: { skipped: true },
      people: { skipped: true },
    },
    list,
  );
const ON: AiNow = { site: SITE, suggestions: true, askHum: true };
const OFF: AiNow = { site: SITE, suggestions: false, askHum: false };
type Settings = Awaited<ReturnType<FirstWeekApi["ai"]>>;
const says = (value: AiNow): Settings => ({ kind: "ok", value });

const sample = session.withRole(session.sampleSession, "Admin");
const admin: session.Session = {
  ...sample,
  sites: sample.sites.map((site, at) =>
    at === 0 ? { ...site, id: SITE } : site,
  ),
};

/** Today, where this phone knows AI is off, and each settings read waits for `replies`. */
async function knownOff(files = phone()) {
  const server = hum(onPms());
  server.holdAsks = true;
  const replies: ((answer: Settings) => Promise<void>)[] = [];
  server.ai = () =>
    new Promise((resolve) => {
      replies.push(async (answer) => {
        resolve(answer);
        await settle();
      });
    });
  const app = open(server, { files });
  const { store } = app;
  store.signedInAs(admin);
  store.siteOpened(SITE);
  store.aiRead(OFF);
  store.inFront(TODAY);
  await settle();
  assert.equal(server.asks.length, 0);
  const reply = async (at: number, answer: Settings) => {
    assert.ok(replies[at], `settings read ${at} was sent`);
    await replies[at](answer);
  };
  return { server, app, store, reply, isOn: () => store.askHumAt(SITE) };
}
type Off = Awaited<ReturnType<typeof knownOff>>;

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

describe("an AI settings read whose Hum, site or access is gone (#1522)", () => {
  const otherHum = async ({ server, app }: Off) => {
    server.list = onPms({ install: OTHER_INSTALL });
    app.store.refresh();
    await settle();
  };
  const leaves: [string, (off: Off) => unknown][] = [
    ["the list is another Hum's", otherHum],
    [
      "their roles changed",
      ({ store }) =>
        store.signedInAs({
          ...admin,
          rolesAt: {
            ...admin.rolesAt,
            [String(admin.sites[0]?.code)]: ["Admin", "Manager"],
          },
        }),
    ],
    [
      "they went to another site and back",
      ({ store }) => {
        store.siteOpened(OTHER_SITE);
        store.siteOpened(SITE);
      },
    ],
  ];
  for (const [when, leave] of leaves) {
    it(`turns nothing on once ${when}, and asks for what is so now`, async () => {
      const off = await knownOff();
      await off.app.back();
      await leave(off);
      await settle();
      await off.reply(0, says(ON));
      assert.equal(off.isOn(), false);
      assert.equal(off.server.asks.length, 0);
      assert.equal(off.server.aiReads, 2);
      await off.reply(1, says(ON));
      assert.equal(off.isOn(), true);
      assert.equal(off.server.asks.length, 1);
    });

    it(`keeps the newer answer when the older one lands last after ${when}`, async () => {
      const off = await knownOff();
      await off.app.back();
      await leave(off);
      await settle();
      await off.reply(1, says({ ...OFF, askHum: true }));
      await off.reply(0, says(ON));
      assert.equal(off.isOn(), true);
      assert.equal(off.server.asks.length, 0);
      await off.reply(0, says(OFF));
      assert.equal(off.isOn(), true);
    });
  }

  it("checks a new Hum even when the old one's off was settled", async () => {
    const off = await knownOff();
    await otherHum(off);
    assert.equal(off.server.aiReads, 1);
    assert.equal(off.server.asks.length, 0);
    await off.reply(0, says(ON));
    assert.equal(off.server.asks.length, 1);
  });

  it("waits through a refused settings read and retries on reconnect", async () => {
    const off = await knownOff();
    await otherHum(off);
    await off.reply(0, { kind: "refused", error: { error: "forbidden" } });
    off.store.setOnline(false);
    await off.app.back();
    assert.equal(off.server.aiReads, 1);
    off.store.setOnline(true);
    await settle();
    assert.equal(off.server.aiReads, 2);
    assert.equal(off.server.asks.length, 0);
    await off.reply(1, says(ON));
    assert.equal(off.server.asks.length, 1);
  });

  const ends: [string, (off: Off) => unknown][] = [
    [
      "they are no longer an Admin there",
      ({ store }) =>
        store.signedInAs({ ...admin, companyRole: null, rolesAt: {} }),
    ],
    [
      "they have no list now",
      async ({ server, store }) => {
        server.list = null;
        store.refresh();
      },
    ],
    [
      "the session ended",
      async ({ server, store }) => {
        server.fail.read = "session_ended";
        store.refresh();
      },
    ],
    ["the app closed the list", ({ store }) => store.close()],
  ];
  for (const [when, end] of ends) {
    it(`is over once ${when}, with nothing kept or asked`, async () => {
      const off = await knownOff();
      await off.app.back();
      await end(off);
      await settle();
      await off.reply(0, says(ON));
      assert.equal(off.isOn(), false);
      assert.equal(off.server.asks.length, 0);
      assert.equal(off.server.aiReads, 1);
      const cold = open(off.server, { files: off.app.files, online: false });
      assert.equal(cold.store.askHumAt(SITE), false);
    });
  }
});

describe("AI settings before the first restored list (#1522)", () => {
  it("keeps a settings-first reply when the install is unchanged", async () => {
    const off = await knownOff();
    const list = Promise.withResolvers<void>();
    off.server.readGate = list.promise;
    await off.app.back();
    await off.reply(0, says(ON));
    assert.equal(off.server.asks.length, 0);
    list.resolve();
    await settle();
    assert.equal(off.isOn(), true);
    assert.equal(off.server.aiReads, 1);
    assert.equal(off.server.asks.length, 1);
  });

  for (const enabled of [false, true]) {
    it(`waits for the restored Hum with suggestions ${enabled ? "on" : "off"}`, async () => {
      const server = hum(onPms());
      const list = "/api/first-week";
      const settings = `/api/sites/${SITE}/ai-acceptance?features=import_matching,rule_drafts,first_week_suggestions,approver_brief`;
      const calls: string[] = [];
      const restored = Promise.withResolvers<Response>();
      const old = Promise.withResolvers<Response>();
      const current = Promise.withResolvers<Response>();
      const acceptance = (on: boolean) =>
        Response.json({
          features: [
            { feature: "first_week_suggestions", on, kept: null },
            { feature: "ask_hum", on, kept: null },
          ],
        });
      const replies = [old, current];
      Object.assign(
        server.api,
        firstWeekApi(SERVER, "token-1", {
          fetch: async (url) => {
            const path = url.slice(SERVER.length);
            calls.push(path);
            if (path === list)
              return calls.length === 1
                ? Response.json(onPms())
                : restored.promise;
            if (path === settings) {
              const reply = replies.shift();
              assert.ok(reply);
              return reply.promise;
            }
            return Response.json({ suggestion: suggestion() });
          },
        }),
      );
      const app = open(server);
      const { store } = app;
      store.signedInAs(admin);
      store.siteOpened(SITE);
      store.aiRead(OFF);
      store.inFront(TODAY);
      await settle();
      await app.back();
      old.resolve(acceptance(true));
      await settle();
      assert.deepEqual(calls, [list, list, settings]);
      assert.equal(store.askHumAt(SITE), false);
      restored.resolve(Response.json(onPms({ install: OTHER_INSTALL })));
      await settle();
      assert.deepEqual(calls, [list, list, settings, settings]);
      assert.equal(store.askHumAt(SITE), false);
      assert.equal(store.suggestion.current(), null);
      current.resolve(acceptance(enabled));
      await settle();
      assert.deepEqual(calls.slice(4), enabled ? [`${list}/suggestion`] : []);
      assert.equal(store.askHumAt(SITE), enabled);
      assert.equal(store.suggestion.current() !== null, enabled);
    });
  }
});

describe("AI settings reads at the same Hum (#1522)", () => {
  it("takes a reply through a list read, another tab and a lost connection", async () => {
    const off = await knownOff();
    await off.app.back();
    off.store.refresh();
    await settle();
    off.store.inFront(null);
    off.store.inFront(TODAY);
    off.store.signedInAs({ ...admin });
    await settle();
    off.store.setOnline(false);
    await off.reply(0, says(ON));
    assert.equal(off.isOn(), true);
    assert.equal(off.server.asks.length, 0, "nothing is asked offline");
    off.store.setOnline(true);
    await settle();
    assert.equal(off.server.asks.length, 1);
    assert.equal(off.server.aiReads, 1);
  });

  it("ends on the newer of two reads, whichever lands first", async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      for (const [older, newer] of [
        [OFF, ON],
        [{ ...OFF, askHum: true }, OFF],
      ] as const) {
        const off = await knownOff();
        await off.app.back();
        await off.app.back();
        for (const at of order)
          await off.reply(at, says(at === 0 ? older : newer));
        const what = JSON.stringify([order, older, newer]);
        assert.equal(off.isOn(), newer.askHum, what);
        assert.equal(off.server.asks.length, newer.suggestions ? 1 : 0, what);
      }
    }
  });

  it("takes the older read when the newer one got no answer", async () => {
    const off = await knownOff();
    await off.app.back();
    await off.app.back();
    await off.reply(1, { kind: "unreachable" });
    await off.reply(0, says(ON));
    assert.equal(off.isOn(), true);
    assert.equal(off.server.asks.length, 1);
  });
});

describe("a refused suggestion and the phone’s access (#1522)", () => {
  /** Hum's own HTTP answers, through the phone's own calls. */
  async function refusedWith(status: number, body: unknown) {
    const server = hum(onPms());
    const calls: string[] = [];
    let reply = (_: Response) => {};
    const real = firstWeekApi(SERVER, "token-1", {
      fetch: (url) => {
        calls.push(url.slice(SERVER.length));
        return new Promise((resolve) => {
          reply = resolve;
        });
      },
    });
    server.api.suggest = real.suggest;
    const app = open(server);
    app.store.siteOpened(SITE);
    app.store.askHumRead(SITE, true);
    app.store.inFront(TODAY);
    await settle();
    assert.deepEqual(calls, ["/api/first-week/suggestion"]);
    const firstReply = reply;
    return {
      server,
      app,
      calls,
      answer: async () => {
        firstReply(new Response(JSON.stringify(body), { status }));
        await settle();
      },
    };
  }

  for (const error of ["session_ended", "signed_out"]) {
    it(`says so once for ${error}, and keeps nothing the AI said`, async () => {
      const { app, calls, answer } = await refusedWith(401, { error });
      await answer();
      assert.deepEqual(app.lost, [error]);
      assert.equal(app.store.suggestion.current(), null);
      assert.equal(app.store.askHumAt(SITE), false);
      assert.equal(calls.length, 1);
    });
  }

  for (const [status, body] of [
    [503, null],
    [503, { error: "session_ended" }],
    [403, { error: "forbidden" }],
    [404, { error: "not_found" }],
    [429, { error: "too_many_requests" }],
  ] as const) {
    it(`leaves them signed in after ${status} ${JSON.stringify(body)}`, async () => {
      const { app, calls, answer } = await refusedWith(status, body);
      await answer();
      assert.deepEqual(app.lost, []);
      assert.equal(app.store.suggestion.current(), null);
      assert.equal(app.store.askHumAt(SITE), true);
      assert.ok(app.store.state().list);
      assert.equal(calls.length, 1);
    });
  }

  it("checks the list once per missing suggestion, without trying the AI again", async () => {
    const server = hum(onPms());
    server.holdAsks = true;
    const app = open(server);
    const { store } = app;
    store.siteOpened(SITE);
    store.askHumRead(SITE, true);
    store.inFront(TODAY);
    await settle();
    for (const [index, error] of [
      "not_found",
      "forbidden",
      "not_found",
    ].entries()) {
      if (index) await app.bring(["asset"]);
      const reads = server.reads();
      const request = server.asks[index];
      assert.ok(request);
      assert.equal(request.automatic, index > 0);
      await request.answer({ kind: "refused", error: { error } });
      mock.timers.tick(60000);
      await app.sync();
      assert.equal(server.reads(), reads + 1);
      assert.equal(server.asks.length, index + 1);
      assert.ok(store.state().list);
      assert.ok(store.askHumAt(SITE));
      assert.deepEqual(app.lost, []);
    }
  });

  it("does not publish an ownership check after switching sites", async () => {
    const { app, server, answer } = await refusedWith(404, {
      error: "not_found",
    });
    const hold = Promise.withResolvers<void>();
    server.readGate = hold.promise;
    server.list = null;
    await answer();
    assert.equal(server.reads(), 2);
    app.store.siteOpened(OTHER_SITE);
    app.store.askHumRead(OTHER_SITE, true);
    hold.resolve();
    await settle();
    assert.ok(app.store.askHumAt(OTHER_SITE));
    assert.ok(app.store.state().list);
    assert.deepEqual(app.lost, []);
  });

  it("ignores a missing suggestion after sign-out or an install change", async () => {
    for (const restore of [false, true]) {
      const { app, server, answer } = await refusedWith(404, {
        error: "not_found",
      });
      if (restore) {
        server.list = onPms({ install: OTHER_INSTALL });
        app.store.refresh();
        await settle();
        app.store.aiRead(ON);
      } else app.files.shelf.forgetList(SERVER, "p-ana");
      const reads = server.reads();
      await answer();
      assert.equal(server.reads(), reads);
      assert.deepEqual(app.lost, []);
    }
  });

  it("keeps the offline checklist if the ownership check cannot connect", async () => {
    const { app, server, answer } = await refusedWith(404, {
      error: "not_found",
    });
    server.fail.read = "no-connection";
    await answer();
    assert.equal(app.store.state().failed, true);
    const cold = open(server, { files: app.files, online: false });
    assert.deepEqual(cold.store.state().list, onPms());
    assert.equal(cold.store.askHumAt(SITE), true);
    assert.equal(cold.store.suggestion.current(), null);
  });

  it("says nothing for an ask that was already over", async () => {
    const overs: ((app: ReturnType<typeof open>) => void)[] = [
      ({ store }) => store.close(),
      ({ store }) => store.setOnline(false),
      ({ store }) => store.siteOpened(OTHER_SITE),
      () => mock.timers.tick(3_000),
    ];
    for (const over of overs) {
      const { app, answer } = await refusedWith(401, {
        error: "session_ended",
      });
      over(app);
      await answer();
      assert.deepEqual(app.lost, []);
    }
  });

  it("drops what was held, with its times, only for a lost session", async () => {
    const server = hum(onPms());
    server.holdAsks = true;
    const app = open(server);
    app.store.siteOpened(SITE);
    app.store.inFront(TODAY);
    await settle();
    await server.asks[0]?.answer({ kind: "ok", value: suggestion() });
    const fetchedAt = app.now;
    app.now += 60_000;
    app.store.setOnline(false);
    const held = app.store.suggestion.current();
    assert.ok(held && held !== "waiting");
    assert.equal(held.fetchedAt, fetchedAt);
    assert.equal(held.suggestion.written_at, suggestion().written_at);
    app.store.setOnline(true);
    await settle();
    await server.asks[1]?.answer({
      kind: "refused",
      error: { error: "session_ended" },
    });
    assert.deepEqual(app.lost, ["session_ended"]);
    const cold = open(server, { files: app.files, online: false });
    cold.store.siteOpened(SITE);
    cold.store.inFront(TODAY);
    assert.equal(cold.store.suggestion.current(), null);
  });
});
