import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AskAnswer,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  type AskState,
  type BacklogOrder,
  can,
} from "@hum/session";
import type { AskHum, useCitedJob } from "../src/ask/AskHum";
import * as asks from "../src/ask/session.ts";
import { mount, type World } from "./render-bar.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const PERSON = "00000000-0000-4000-8000-0000000000e1";
const ASSET: AskScope = {
  source: "asset",
  id: "00000000-0000-4000-8000-0000000000a1",
};
const planner = asks.askReaderOf(PERSON, SITE, ["Planner"]);

const order = (id: string): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 1,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: null,
  asset: null,
  locations: [],
  assigned: [],
});
const jobs = (...ids: string[]): AskAnswer => ({
  kind: "jobs",
  levels: null,
  orders: ids.map(order),
  before: null,
});

const settled = () => new Promise((done) => setImmediate(done));

/** A server whose replies wait while `hold` is on. */
function server() {
  const sent: AskRequest[] = [];
  const held: (() => void)[] = [];
  const at = {
    outcome: null as AskOutcome | null,
    ids: ["7"],
    hold: false,
  };
  const reply = (request: AskRequest): AskOutcome =>
    at.outcome ?? {
      state: "ready",
      access: "stamp",
      names: ["Line 3"],
      as_of: new Date(Date.UTC(2026, 11, 22, 15, sent.length)).toISOString(),
      answers: request.questions.map(() => jobs(...at.ids)),
    };
  return {
    sent,
    at,
    release() {
      at.hold = false;
      for (const go of held.splice(0)) go();
    },
    api: {
      async ask(_site: string, request: AskRequest) {
        sent.push(request);
        if (at.hold) await new Promise<void>((go) => held.push(go));
        return reply(request);
      },
    },
  };
}

async function talking() {
  const hum = server();
  const lost: string[] = [];
  const session = asks.askSession({
    ...hum.api,
    onSignedOut: (error) => lost.push(error),
  });
  session.setReader(planner);
  session.open(ASSET);
  await settled();
  assert.ok(session.ask("show jobs"));
  await settled();
  const kinds: string[] = [];
  const read = () => session.readFor(planner.key);
  session.subscribe(() => kinds.push(read().kind));
  return { ...hum, session, lost, kinds, read };
}

const shownJobs = (state: AskState) =>
  state.kind === "ready"
    ? state.turns.flatMap(({ answer }) =>
        answer.kind === "jobs" ? answer.orders.map(({ id }) => id) : [],
      )
    : null;

describe("Ask Hum after a sync that changes nothing in the session", () => {
  it("checks with the server and never leaves the answers", async () => {
    const { session, sent, kinds, read } = await talking();
    const before = sent.length;
    session.synced();
    await settled();
    assert.equal(sent.length, before + 1);
    assert.deepEqual(sent.at(-1), {
      scope: ASSET,
      access: "stamp",
      questions: ["show jobs"],
    });
    assert.deepEqual(kinds, []);
    assert.deepEqual(shownJobs(read()), ["7"]);
  });

  for (const state of ["ai_off", "changed", "no_access"] as const)
    it(`takes the answers away when the server says ${state}`, async () => {
      const { session, at, read } = await talking();
      at.outcome = { state };
      session.synced();
      await settled();
      assert.deepEqual(read(), { kind: "closed", ended: state });
    });

  it("hides them when access can't be verified, and recovers on the next sync", async () => {
    const { session, at, read } = await talking();
    at.outcome = { state: "unverified" };
    session.synced();
    await settled();
    assert.equal(read().kind, "unverified");
    at.outcome = null;
    session.synced();
    await settled();
    assert.deepEqual(shownJobs(read()), ["7"]);
  });

  it("shows changed records from the one reply, and signs out on a lost session", async () => {
    const { session, sent, at, lost, read } = await talking();
    const before = sent.length;
    at.ids = ["8"];
    session.synced();
    await settled();
    assert.deepEqual(shownJobs(read()), ["8"]);
    assert.equal(sent.length, before + 1);
    at.outcome = { state: "signed_out", error: "session_ended" };
    session.synced();
    await settled();
    assert.deepEqual(lost, ["session_ended"]);
  });

  it("checks once more, not once each, for syncs during a check", async () => {
    const { session, sent, at, release } = await talking();
    const before = sent.length;
    at.hold = true;
    session.synced();
    session.synced();
    session.synced();
    assert.equal(sent.length, before + 1);
    release();
    await settled();
    await settled();
    assert.equal(sent.length, before + 2);
  });

  it("drops a check that a newer question overtook", async () => {
    const { session, at, release, read } = await talking();
    at.hold = true;
    session.synced();
    assert.ok(session.ask("show P1 jobs"));
    release();
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.equal(state.turns.length, 2);
  });

  it("asks for no answers while minimized", async () => {
    const { session, sent } = await talking();
    session.leave();
    await settled();
    session.synced();
    await settled();
    assert.deepEqual(sent.at(-1)?.questions, []);
  });
});

describe("Ask Hum as the app leaves the screen", () => {
  it("shows nothing until the check on return has answered", async () => {
    const { session, at, release, read, kinds } = await talking();
    const version = session.version();
    session.cover();
    assert.ok(session.version() > version);
    assert.deepEqual(kinds, ["checking"]);
    assert.equal(shownJobs(read()), null);
    at.hold = true;
    session.recheck();
    assert.equal(shownJobs(read()), null);
    release();
    await settled();
    assert.deepEqual(shownJobs(read()), ["7"]);
  });

  it("keeps a reply that lands in the background hidden", async () => {
    const { session, at, release, read } = await talking();
    at.hold = true;
    session.recheck();
    session.cover();
    release();
    await settled();
    assert.equal(shownJobs(read()), null);
  });
});

const phone: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
};

describe("the phone's Ask Hum hook", () => {
  it("checks quietly on sync, and hides on disconnect and in the background", async () => {
    const hum = server();
    let appState: (now: string) => void = () => {};
    const probe = mount(
      phone,
      "../test/ask-page-probe.tsx",
      "AskHumProbe",
      {
        ...asks,
        can,
        askApi: () => hum.api,
        useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
        AppState: {
          addEventListener: (_: string, heard: typeof appState) => {
            appState = heard;
            return { remove() {} };
          },
        },
      },
      ["ask/AskHum.tsx"],
    );
    let ask: AskHum | null = null;
    const held = ["Planner"];
    const show = (syncedAt: number, online = true) => {
      probe.show(() => ({
        options: {
          server: "https://hum.example",
          token: "token",
          personId: PERSON,
          siteId: SITE,
          held,
          refreshed: "the same session",
          syncedAt,
          online,
          onSignedOut: () => {},
        },
        seen: (now: AskHum | null) => {
          ask = now;
        },
      }));
      assert.ok(ask);
      return ask as AskHum;
    };
    show(1).session.open(ASSET);
    await settled();
    assert.ok(show(1).session.ask("show jobs"));
    await settled();
    const before = hum.sent.length;

    hum.at.hold = true;
    assert.deepEqual(shownJobs(show(2).state), ["7"]);
    assert.equal(hum.sent.length, before + 1);
    assert.deepEqual(shownJobs(show(2).state), ["7"]);
    hum.release();
    await settled();
    assert.deepEqual(shownJobs(show(2).state), ["7"]);

    hum.at.outcome = { state: "unverified" };
    show(2, false);
    assert.equal(shownJobs(show(2, false).state), null);
    await settled();
    assert.equal(show(2, false).state.kind, "unverified");
    hum.at.outcome = null;
    show(2);
    await settled();
    assert.deepEqual(shownJobs(show(2).state), ["7"]);

    appState("background");
    assert.equal(shownJobs(show(2).state), null);
    appState("active");
    await settled();
    assert.deepEqual(shownJobs(show(2).state), ["7"]);

    hum.at.outcome = { state: "ai_off" };
    show(3);
    await settled();
    assert.deepEqual(show(3).state, { kind: "closed", ended: "ai_off" });
  });
});

describe("a cited job this phone doesn't hold yet", () => {
  async function citing() {
    const talk = await talking();
    const phoneHas = new Set<string>();
    const opened: string[] = [];
    let fetches = 0;
    const probe = mount(
      phone,
      "../test/ask-page-probe.tsx",
      "CitedJobProbe",
      { ...asks },
      ["ask/AskHum.tsx"],
    );
    let cited: ReturnType<typeof useCitedJob> | null = null;
    const show = () => {
      probe.show(() => ({
        options: {
          session: talk.session,
          state: talk.read(),
          hasOrder: (id: string) => phoneHas.has(id),
          onFetchOrder: () => fetches++,
          onOpenOrder: (id: string) => opened.push(id),
        },
        seen: (now: ReturnType<typeof useCitedJob>) => {
          cited = now;
        },
      }));
      assert.ok(cited);
      return cited as ReturnType<typeof useCitedJob>;
    };
    show();
    return {
      ...talk,
      phoneHas,
      opened,
      show,
      unmount: probe.unmount,
      fetches: () => fetches,
    };
  }

  it("is checked live, synced, and opens once it arrives", async (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, sent, phoneHas, opened, fetches, read } = await citing();
    const before = sent.length;
    const opening = show().open("7");
    assert.equal(sent.length, before + 1);
    assert.equal(fetches(), 0);
    await opening;
    assert.equal(fetches(), 1);
    assert.deepEqual(show().waiting, { id: "7", late: false });
    assert.deepEqual(shownJobs(read()), ["7"]);
    assert.deepEqual(opened, []);

    phoneHas.add("7");
    show();
    await settled();
    show();
    assert.deepEqual(opened, ["7"]);
    assert.ok(sent.length > before + 1, "checked again before it opens");
  });

  it("isn't synced or opened once the server no longer cites it", async (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, at, phoneHas, opened, fetches } = await citing();
    at.ids = ["8"];
    await show().open("7");
    assert.equal(fetches(), 0);
    phoneHas.add("7");
    assert.equal(show().waiting, null);
    await settled();
    assert.deepEqual(opened, []);
  });

  it("says when it is late, doesn't open by surprise, and can be tried again", async (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, phoneHas, opened, fetches } = await citing();
    await show().open("7");
    show();
    test.mock.timers.tick(asks.CITED_WAIT_MS);
    assert.deepEqual(show().waiting, { id: "7", late: true });
    await show().open("7");
    assert.equal(fetches(), 2);
    show();
    test.mock.timers.tick(asks.CITED_WAIT_MS);
    phoneHas.add("7");
    show();
    await settled();
    assert.deepEqual(opened, []);
    await show().open("7");
    assert.deepEqual(opened, ["7"]);
  });

  it("stays put after another conversation, another reader or a closed sheet", async (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    for (const change of ["conversation", "reader", "closed"] as const) {
      const { show, session, phoneHas, opened, unmount, fetches } =
        await citing();
      const opening = show().open("7");
      if (change === "conversation") {
        show().drop();
        session.start({ ...ASSET, id: "00000000-0000-4000-8000-0000000000a2" });
      } else if (change === "reader") session.setReader(null);
      else unmount();
      await opening;
      await settled();
      assert.equal(fetches(), 0, change);
      phoneHas.add("7");
      if (change !== "closed") show();
      await settled();
      assert.deepEqual(opened, [], change);
    }
  });

  it("doesn't open when the page changes during the last check", async (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, session, at, release, phoneHas, opened } = await citing();
    phoneHas.add("7");
    at.hold = true;
    const opening = show().open("7");
    session.leave();
    release();
    await opening;
    assert.deepEqual(opened, []);
  });
});
