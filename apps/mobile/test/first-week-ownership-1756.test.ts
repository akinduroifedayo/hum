import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import type { FirstWeekApi } from "../src/first-week/api.ts";
import type { Front } from "../src/first-week/store.ts";
import {
  hum,
  OTHER_SITE,
  open,
  phone,
  SERVER,
  SITE,
  settle,
  week,
} from "./first-week-samples-1517.ts";

// A list read answered for the access a person had before it changed (#1756).

type Answer = Awaited<ReturnType<FirstWeekApi["read"]>>;
const TODAY: Front = { place: "today", site: SITE };
const site = session.currentSite(session.sampleSession);
/** Admin at these sites, and only a Planner at the others. */
const adminAt = (...codes: ("A" | "B")[]): session.Session => ({
  ...session.sampleSession,
  guest: undefined,
  companyRole: null,
  currentSiteCode: "A",
  sites: [
    { ...site, id: SITE, code: "A" },
    { ...site, id: OTHER_SITE, code: "B" },
  ],
  rolesAt: {
    A: [codes.includes("A") ? "Admin" : "Planner"],
    B: [codes.includes("B") ? "Admin" : "Planner"],
  },
});
const both = adminAt("A", "B");
const onlyB = adminAt("B");
const onlyA = adminAt("A");

/** The first Admin's phone. Hum answers each read at once, but `hold` keeps answers on their way. */
function started(list: session.FirstWeek | null = week()) {
  const server = hum(list);
  const { read } = server.api;
  const late: (() => Promise<void>)[] = [];
  let holding = false;
  server.api.read = async () => {
    const answer: Answer = await read();
    if (holding)
      await new Promise<void>((land) => {
        late.push(async () => {
          land();
          await settle();
        });
      });
    return answer;
  };
  const files = phone();
  const app = open(server, { files, online: false });
  app.store.signedInAs(both);
  app.store.siteOpened(SITE);
  app.store.inFront(TODAY);
  return {
    server,
    app,
    store: app.store,
    late,
    hold: (on: boolean) => {
      holding = on;
    },
    savedList: () => files.shelf.open(SERVER, "p-ana").list()?.list ?? null,
    roles: async (now: session.Session, onHum: session.FirstWeek | null) => {
      server.list = onHum;
      app.store.signedInAs(now);
      await settle();
    },
  };
}
type Started = ReturnType<typeof started>;

/** Admin at A is lost, and Hum's 404 for it is still on its way. */
async function losing() {
  const at = started();
  await at.app.sync();
  assert.ok(at.store.state().list);
  at.hold(true);
  await at.roles(onlyB, null);
  assert.equal(at.late.length, 1);
  at.hold(false);
  return at;
}
const land = async ({ late }: Started) => {
  const next = late.shift();
  assert.ok(next, "an answer is on its way");
  await next();
};
/** Everything that reads the list again within one session. */
const useAgain = async ({ app, store }: Started) => {
  await app.back();
  store.setOnline(false);
  await app.sync();
  store.refresh();
  await settle();
};

describe("a first-week read from before access changed (#1756)", () => {
  it("reads again when a 404 lands after Admin is given back", async () => {
    const at = await losing();
    const fresh = week({}, { hidden: true });
    await at.roles(both, fresh);
    assert.equal(at.server.reads(), 2);
    await land(at);
    assert.deepEqual(at.store.state().list, fresh);
    assert.equal(at.server.reads(), 3, "one more read");
    await useAgain(at);
    assert.equal(at.server.reads(), 6);
    assert.deepEqual(at.app.lost, []);
  });

  it("reads again when Admin is given back after the 404 landed", async () => {
    const at = await losing();
    await land(at);
    assert.equal(at.store.state().list, null);
    assert.equal(at.savedList(), null);
    await at.roles(both, week());
    assert.deepEqual(at.store.state().list, week());
    assert.equal(at.server.reads(), 3);
    await useAgain(at);
    assert.equal(at.server.reads(), 6);
  });

  it("recovers when the first read of all is the one that is late", async () => {
    const at = started(null);
    at.hold(true);
    await at.app.sync();
    at.hold(false);
    await at.roles(onlyB, null);
    await at.roles(both, week());
    await land(at);
    assert.deepEqual(at.store.state().list, week());
    assert.equal(at.server.reads(), 2);
  });

  it("recovers on reconnecting when the late 404 lands offline", async () => {
    const at = await losing();
    await at.roles(both, week());
    at.store.setOnline(false);
    await land(at);
    assert.equal(at.server.reads(), 2, "nothing is asked offline");
    await at.app.sync();
    assert.equal(at.store.state().list?.site_id, SITE);
    assert.equal(at.server.reads(), 3);
  });

  it("keeps a waiting choice through the late 404, and sends it once", async () => {
    const at = await losing();
    await at.roles(both, week());
    at.store.skip("labels", true);
    await land(at);
    assert.deepEqual(at.server.writes(), ["skip labels"]);
    const { list } = at.store.state();
    assert.ok(list?.steps[1].known && list.steps[1].skipped);
  });

  for (const first of [true, false])
    it(`never keeps ${first ? "a first" : "a newer"} list that lands after Admin is lost`, async () => {
      const at = started();
      if (!first) await at.app.sync();
      const newer = week({ labels: { counts: { labelled: 7 } } });
      at.server.list = newer;
      at.hold(true);
      await (first ? at.app.sync() : at.app.back());
      at.hold(false);
      const seen: (session.FirstWeek | null)[] = [];
      at.store.subscribe(() => seen.push(at.store.state().list));
      await at.roles(onlyB, null);
      await land(at);
      assert.equal(at.store.state().list, null);
      assert.equal(at.store.state().known, null);
      assert.equal(at.savedList(), null);
      const labelled = seen.map((list) => {
        const labels = list?.steps[1];
        return labels?.known ? labels.counts.labelled : null;
      });
      assert.ok(!labelled.includes(7), "and never shows it");
      const reads = at.server.reads();
      assert.equal(reads, first ? 2 : 3);
      await useAgain(at);
      assert.equal(at.server.reads(), reads, "and Hum is left alone");
    });

  it("drops the list for a late 404 once Admin is lost, even if Hum can't be read again", async () => {
    const at = started();
    await at.app.sync();
    at.server.list = null;
    at.hold(true);
    await at.app.back();
    at.hold(false);
    await at.roles(onlyB, null);
    at.server.fail.read = "no-connection";
    await land(at);
    assert.equal(at.server.reads(), 3);
    assert.equal(at.store.state().list, null);
    assert.equal(at.savedList(), null);
  });

  it("reads again for a list sent before Admin was lost and given back", async () => {
    const at = started();
    await at.app.sync();
    at.hold(true);
    await at.app.back();
    at.hold(false);
    const fresh = week({ labels: { counts: { labelled: 9 } } });
    await at.roles(onlyB, null);
    await at.roles(both, fresh);
    await land(at);
    assert.deepEqual(at.store.state().list, fresh);
    assert.equal(at.server.reads(), 3);
  });

  it("takes a late list when only another site's access changed", async () => {
    const at = started();
    at.hold(true);
    await at.app.sync();
    at.hold(false);
    at.store.reportOpened(SITE, null);
    await at.roles(onlyA, week());
    await land(at);
    assert.deepEqual(at.store.state().list, week());
    assert.deepEqual(at.server.writes(), ["report here null"]);
  });

  it("asks once more, and no further, for someone who has no list", async () => {
    const at = started(null);
    at.hold(true);
    await at.app.sync();
    at.hold(false);
    await at.roles(onlyB, null);
    await at.roles(both, null);
    await at.roles(onlyA, null);
    await land(at);
    assert.equal(at.server.reads(), 2, "one for all three changes");
    await useAgain(at);
    await at.roles({ ...onlyA }, null);
    assert.equal(at.server.reads(), 2);
    assert.equal(at.store.state().list, null);
  });

  it("asks once for a 404 with no change of access", async () => {
    const at = started(null);
    at.hold(true);
    await at.app.sync();
    at.hold(false);
    await at.roles({ ...both }, null);
    at.store.siteOpened(OTHER_SITE);
    await land(at);
    await useAgain(at);
    assert.equal(at.server.reads(), 1);
  });

  it("keeps nothing of a late answer after signing out", async () => {
    const at = await losing();
    await at.roles(both, week());
    at.app.files.shelf.forgetList(SERVER, "p-ana");
    await land(at);
    assert.equal(at.savedList(), null);
    assert.equal(at.server.reads(), 2);
    const other = open(at.server, {
      files: at.app.files,
      person: "p-ben",
      online: false,
    });
    assert.equal(other.store.state().list, null);
  });
});
