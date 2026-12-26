import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
import { DeviceStore, httpTransport } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { labourSeen } from "../src/approvals/labour.ts";
import { trackWholeSites } from "../src/approvals/whole-sites.ts";
import { RETRY_MS, syncLane } from "../src/sync/lane.ts";
import { evidence, later, phone, tick, unlaboured } from "./approvals-scene.ts";

// When a site counts as whole, and so when an approval loses labour cost, over
// the phone's own lane, transport and database (#1524). Only Hum is a stand-in.

const SERVER = "https://plant.invalid";
const SITE = "00000000-0000-4000-8000-0000000000f1";
const OTHER = "00000000-0000-4000-8000-0000000000f2";
const priced = /412|226/;
/** A sync passes through more turns than an approval's own reads do. */
const settle = async () => {
  for (let i = 0; i < 40; i += 1) await tick();
};
const setting = (version: number, labour_cost_open: boolean) => ({
  table: "site_labour_setting",
  row: {
    id: "00000000-0000-4000-8000-0000000000f9",
    site_id: SITE,
    version,
    field_versions: {},
    deleted_at: null,
    categories: [],
    name_keys: {},
    labour_cost_open,
  },
});
const page = (rows: ReturnType<typeof setting>[] = [], more = false) => ({
  rows,
  more,
});

/** One open approval with labour in it, on a phone about to sync. */
async function syncing(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const db = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => db.close());
  const scene = phone();
  const { store, server } = scene;
  store.open("a");
  await settle();
  const shown = () => JSON.stringify(store.state().evidence);
  assert.match(shown(), priced);
  server.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
  server.brief = () => ({ ai_on: true, ready: true, brief: null });

  /** Each pull takes the next: a page of both sites, or a failure. */
  const pulls: (ReturnType<typeof page> | "fails" | Promise<unknown>)[] = [];
  let cursor = 0;
  let whole: readonly string[] = [SITE];
  const told: (readonly string[])[] = [];
  const look = () =>
    store.setLabour(
      labourSeen(db, SITE, { roles: ["Supervisor"] }, whole.includes(SITE)),
    );
  /** The app opens this database: what SignedIn does with one. */
  function open() {
    const tracked = trackWholeSites(db, (sites) => {
      whole = sites;
      told.push(sites);
      look();
    });
    const lane = syncLane({
      store: db,
      transport: httpTransport({
        baseUrl: SERVER,
        token: () => "key",
        fetch: async (url) => {
          assert.equal(new URL(url).pathname, "/api/sync/pull");
          const next = pulls.shift() ?? page();
          if (next instanceof Promise) await next;
          if (next === "fails")
            return Response.json({ error: "unavailable" }, { status: 503 });
          cursor += 1;
          return Response.json({
            sites: [SITE, OTHER],
            pages: [SITE, OTHER].map((site_id) => ({
              site_id,
              cursor: String(cursor),
              ...(next instanceof Promise ? page() : next),
              ...(site_id === OTHER && { rows: [] }),
            })),
          });
        },
      }),
      linkUp: true,
      active: true,
      onStatus: look,
      onSynced: tracked.synced,
      onLost: () => assert.fail("lost"),
    });
    t.after(() => lane.retire());
    return lane;
  }
  return { db, open, pulls, told, shown, whole: () => [...whole].sort() };
}

test("a first download of several pages makes a site whole at its end, and labour closes then", async (t) => {
  const p = await syncing(t);
  const last = later();
  p.pulls.push(page([], true), page([], true), last.promise);
  p.open().sync();
  assert.deepEqual(p.told, [[]], "nothing is whole as the database opens");
  await settle();
  assert.equal(p.pulls.length, 0, "the last page is on its way");
  assert.ok(SITE in p.db.cursors());
  assert.deepEqual(p.whole(), []);
  assert.match(p.shown(), priced);
  last.resolve(undefined);
  await settle();
  assert.deepEqual(p.whole(), [SITE, OTHER]);
  assert.equal(p.told.length, 2, "once for the whole sync");
  assert.doesNotMatch(p.shown(), priced);
});

test("a download that fails partway makes nothing whole until a later one finishes", async (t) => {
  const p = await syncing(t);
  p.pulls.push(page([], true), "fails");
  p.open().sync();
  await settle();
  assert.ok(SITE in p.db.cursors());
  assert.deepEqual(p.told, [[]]);
  assert.match(p.shown(), priced);
  p.pulls.push(page([], true), page());
  t.mock.timers.tick(RETRY_MS);
  await settle();
  assert.deepEqual(p.whole(), [SITE, OTHER]);
  assert.doesNotMatch(p.shown(), priced);
});

test("a download stopped partway makes nothing whole, nor does opening its database again", async (t) => {
  const p = await syncing(t);
  const last = later();
  p.pulls.push(page([], true), last.promise);
  const lane = p.open();
  lane.sync();
  await settle();
  lane.retire();
  last.resolve(undefined);
  await settle();
  assert.deepEqual(p.told, [[]]);
  assert.match(p.shown(), priced);
  // Its cursor is still there from the pages that came in.
  assert.ok(SITE in p.db.cursors());
  const again = p.open();
  assert.deepEqual(p.told, [[], []]);
  assert.match(p.shown(), priced);
  again.sync();
  await settle();
  assert.deepEqual(p.whole(), [SITE, OTHER]);
  assert.doesNotMatch(p.shown(), priced);
});

test("a setting that comes in says so at once, and an open one keeps labour once the site is whole", async (t) => {
  for (const isOpen of [true, false])
    await t.test(isOpen ? "open" : "closed", async (t) => {
      const p = await syncing(t);
      p.pulls.push(page([setting(1, isOpen)], true), "fails");
      p.open().sync();
      await settle();
      assert.deepEqual(p.whole(), []);
      const kept = isOpen ? assert.match : assert.doesNotMatch;
      kept(p.shown(), priced);
      t.mock.timers.tick(RETRY_MS);
      await settle();
      assert.deepEqual(p.whole(), [SITE, OTHER]);
      kept(p.shown(), priced);
    });
});

// SignedIn and PhoneShell don't run under Node, so their own lines are read.
test("SignedIn and PhoneShell hand these parts what they are tested with", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").replace(
      /\s+/g,
      " ",
    );
  const signedIn = source("SignedIn.tsx");
  for (const line of [
    "store.current = opened; const whole = trackWholeSites(opened, setWholeSites);",
    "onSynced: () => { whole.synced();",
    "device: ready ? store.current : null, revision, wholeSites,",
    "approvals?.load(); recountApprovals.current();",
  ])
    assert.equal(signedIn.split(line).length, 2, line);
  assert.equal(signedIn.split("setWholeSites").length, 3);
  const shell = source("shell/PhoneShell.tsx");
  for (const line of [
    'openTappedApproval(plan.open?.kind === "approval" ? plan.open.id : null);',
    'atInbox: tab === "inbox" && !inboxPushed && !workOrderOpen,',
    "store: inbox.approvals?.store, siteId: site.id,",
  ])
    assert.equal(shell.split(line).length, 2, line);
});
