import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
import { can, type Role } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { labourSeen } from "../src/approvals/labour.ts";
import { approvalStore } from "../src/approvals/store.ts";
import {
  brief,
  evidence,
  later,
  lines,
  listed,
  phone,
  screen,
  settle,
  unlaboured,
  work,
} from "./approvals-scene.ts";
import { screen as read, words } from "./inbox-screen.ts";
import { mount } from "./render-bar.ts";

// Labour cost that closes to an approver leaves everything their phone kept,
// whatever is open when the phone hears of it (#1524, Labour rule 7).

type Store = ReturnType<typeof approvalStore>;
const open = { cost: true, version: 1 };
const closed = { cost: false, version: 2 };
const priced = /412|226/;
const held = (store: Store) => JSON.stringify(store.state().evidence);
/** Opens it with no signal: what this phone kept of it. */
const kept = (store: Store, id: string) => {
  store.connect(false);
  store.open(id);
  return held(store);
};
/** A was read with labour in it; B, which is open now, has no similar work. */
async function twoRead() {
  const scene = phone();
  const { store, server } = scene;
  store.setLabour(open);
  await store.queue();
  store.open("a");
  await settle();
  assert.match(held(store), priced);
  assert.equal(lines(store.state()), 3);
  server.evidence = (id) => evidence(id, { ai_on: true });
  server.brief = () => ({ ai_on: true, ready: true, brief: null });
  store.open("b");
  await settle();
  assert.deepEqual(listed(store.state()), []);
  return scene;
}

test("labour that closes while an approval with no similar work is open leaves the others too", async () => {
  const { store } = await twoRead();
  store.setLabour(closed);
  await store.load();
  await settle();
  assert.deepEqual(listed(store.state()), []);
  assert.doesNotMatch(kept(store, "a"), priced);
  assert.equal(listed(store.state()), "missing");
  assert.equal(lines(store.state()), null);
  assert.ok(!read(screen(store)()).some((line) => priced.test(line)));
});

test("so it does with no approval open, and with no signal when it closes", async () => {
  for (const when of ["none open", "offline", "offline on it"]) {
    const { store } = await twoRead();
    if (when === "none open") store.open(null);
    else store.connect(false);
    if (when === "offline on it") {
      store.open("a");
      assert.match(held(store), priced);
    }
    const drawn: string[] = [];
    store.subscribe(() => drawn.push(held(store)));
    store.setLabour(closed);
    if (when === "offline on it") {
      assert.equal(drawn.length, 1, "one step");
      assert.equal(listed(store.state()), "missing");
    }
    assert.doesNotMatch(kept(store, "a"), priced, when);
    assert.equal(store.state().item?.approval_id, "a");
    for (const was of drawn) assert.doesNotMatch(was, priced);
  }
});

test("a role that still approves but no longer sees labour leaves nothing of it, with signal or without", async () => {
  for (const online of [true, false]) {
    const { store } = await twoRead();
    store.setRoles(["Manager"]);
    await store.queue();
    store.open("a");
    await settle();
    store.connect(online);
    store.setRoles(["Supervisor"]);
    store.setLabour(closed);
    assert.equal(store.state().evidence, null);
    store.connect(false);
    store.open("a");
    assert.equal(store.state().item, null);
    assert.equal(store.state().evidence, null);
  }
});

test("evidence asked for before labour closed never lands, and is asked for again", async () => {
  const { store, server, asked } = phone();
  store.setLabour(open);
  const slow = later();
  server.evidence = () => slow.promise;
  store.open("a");
  await settle();
  server.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
  server.brief = () => ({ ai_on: true, ready: true, brief: null });
  store.setLabour(closed);
  await settle();
  slow.resolve(evidence("a", { similar: [work(1)] }));
  await settle();
  assert.equal(asked.filter((a) => a === "GET evidence a").length, 2);
  words(screen(store)(), "3 h 20 min, $186 in parts");
  assert.doesNotMatch(kept(store, "a"), priced);
});

test("a brief asked for before labour closed never lands, on screen or kept", async () => {
  // With none beside it, the similar work can have come after it was read.
  for (const similar of [[work(1)], []]) {
    const { store, server, asked } = phone();
    store.setLabour(open);
    const slow = later();
    server.evidence = (id) => evidence(id, { similar });
    server.brief = () => slow.promise;
    store.open("a");
    await settle();
    assert.equal(lines(store.state()), "awaited");
    server.evidence = (id) => evidence(id, { similar: [] });
    server.brief = () => ({ ai_on: true, ready: true, brief: null });
    store.setLabour(closed);
    slow.resolve(brief("a"));
    await settle();
    assert.equal(lines(store.state()), null);
    assert.equal(asked.filter((a) => a === "POST brief a").length, 2);
    assert.doesNotMatch(kept(store, "a"), priced);
  }
});

test("a brief that says what the work cost goes, even beside no similar work", async () => {
  for (const by of ["synced", "server"]) {
    const { store, server } = phone();
    store.setLabour(open);
    server.evidence = (id) => evidence(id);
    await store.queue();
    store.open("a");
    await settle();
    assert.equal(lines(store.state()), 3);
    server.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
    server.brief = () => ({ ai_on: true, ready: true, brief: null });
    store.open("b");
    if (by === "synced") store.setLabour(closed);
    await settle();
    assert.doesNotMatch(kept(store, "a"), priced, by);
  }
});

test("an approval read again across the change brings nothing back", async () => {
  const { store, server } = phone();
  store.setLabour(open);
  store.open("a");
  await settle();
  const get = server.get;
  const slow = later();
  server.get = () => slow.promise;
  const reading = store.load();
  server.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
  server.brief = () => ({ ai_on: true, ready: true, brief: null });
  store.setLabour(closed);
  assert.doesNotMatch(held(store), priced);
  slow.resolve(get("a"));
  await reading;
  assert.doesNotMatch(held(store), priced);
  await settle();
  assert.deepEqual(listed(store.state()), ["WO-1"]);
  assert.doesNotMatch(kept(store, "a"), priced);
});

test("the site closing doesn't touch a decision on its way", async () => {
  const { store, server, calls } = phone();
  store.setLabour(open);
  store.open("a");
  await settle();
  const sent = later();
  server.post = () => sent.promise as Promise<Response>;
  const item = store.state().item;
  assert.ok(item);
  const sending = store.send(item, { kind: "approve" });
  store.setLabour(closed);
  assert.equal(store.state().busy, true);
  sent.resolve(
    Response.json({
      decided: {
        approval_id: "a",
        work_order_id: "job-a",
        decision: "approved",
        reason: null,
        by: { id: "me", name: "Mei Park" },
        decided_as: "approver",
        at: item.asked_at,
        rule: item.rule,
        estimated_cost: 0,
        own_request: false,
        started_before: false,
      },
    }),
  );
  assert.equal(await sending, true);
  assert.equal(calls.filter((c) => c.body).length, 1);
});

test("similar work and briefs with no labour in them stay when it closes", async () => {
  const { store, server } = phone();
  store.setLabour(open);
  await store.queue();
  const plain = brief("a");
  assert.ok(plain.brief);
  plain.brief.lines = plain.brief.lines.filter(
    ({ fact }) => fact !== "similar_cost",
  );
  server.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
  server.brief = () => plain;
  store.open("a");
  await settle();
  store.open(null);
  store.setLabour(closed);
  kept(store, "a");
  assert.deepEqual(listed(store.state()), ["WO-1"]);
  assert.equal(lines(store.state()), 2);
});

test("not known yet is no reason to clear, nor is labour opening", async () => {
  for (const next of [null, { cost: true, version: 5 }, open]) {
    const { store, asked } = await twoRead();
    const sent = asked.length;
    store.setLabour(next);
    await settle();
    assert.equal(asked.length, sent);
    assert.match(kept(store, "a"), priced);
    assert.equal(lines(store.state()), 3);
    assert.ok(
      read(screen(store)()).some((line) => line.startsWith("Fetched ")),
    );
  }
});

test("a server that opened labour before the phone synced it is believed, and asked once", async () => {
  const { store, server, asked } = phone();
  server.brief = () => ({ ai_on: true, ready: true, brief: null });
  store.setLabour({ cost: false, version: 1 });
  await store.queue();
  store.open("a");
  await settle();
  assert.match(held(store), priced);
  // Every sync says the same again, as a new object.
  for (let i = 0; i < 3; i += 1) store.setLabour({ cost: false, version: 1 });
  await settle();
  assert.match(held(store), priced);
  assert.equal(asked.length, 2);
  // It opened and closed again between two syncs: only the version tells.
  store.setLabour({ cost: false, version: 3 });
  assert.doesNotMatch(held(store), priced);
  await settle();
  assert.equal(asked.filter((a) => a.startsWith("GET")).length, 2);
});

test("evidence goes with its item, on screen and in the store", async () => {
  const { store, server } = phone();
  store.open("a");
  await settle();
  assert.match(held(store), priced);
  const slow = later();
  server.get = () => slow.promise;
  store.open("b");
  assert.equal(store.state().item, null);
  assert.equal(store.state().evidence, null);
  store.connect(false);
  store.open("c");
  assert.equal(store.state().evidence, null);
});

// From here the shipped hook, over a real phone database.

const SITE = "00000000-0000-4000-8000-0000000000f1";
const OTHER = "00000000-0000-4000-8000-0000000000f2";
const setting = (site: string, version: number, labour_cost_open: boolean) => ({
  table: "site_labour_setting",
  row: {
    id: `${site.slice(0, -1)}9`,
    site_id: site,
    version,
    field_versions: {},
    deleted_at: null,
    categories: [],
    name_keys: {},
    labour_cost_open,
  },
});
function database(t: TestContext) {
  const db = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => db.close());
  let n = 0;
  const pull = (
    rows: ReturnType<typeof setting>[] = [],
    more = false,
    sites = [SITE, OTHER],
  ) =>
    db.applyPull({
      sites,
      pages: sites.map((site_id) => ({
        site_id,
        cursor: String(++n),
        more,
        rows: rows.filter(({ row }) => row.site_id === site_id),
      })),
    });
  return { db, pull };
}

test("missing means closed only once every page of the site is in", (t) => {
  const { db, pull } = database(t);
  const seen = (role: Role, whole: boolean, site = SITE) =>
    labourSeen(db, site, { roles: [role] }, whole);
  assert.equal(seen("Supervisor", false), null);
  pull([], true);
  assert.ok(SITE in db.cursors(), "a cursor doesn't mean the site is whole");
  assert.equal(seen("Supervisor", false), null);
  assert.deepEqual(seen("Supervisor", true), { cost: false, version: 0 });
  for (const role of ["Manager", "Admin"] as const)
    assert.equal(seen(role, false)?.cost, true, role);
  pull([setting(SITE, 1, true)]);
  assert.deepEqual(seen("Supervisor", false), { cost: true, version: 1 });
  assert.equal(seen("Supervisor", true, OTHER)?.cost, false);
  pull([setting(SITE, 2, false)]);
  assert.deepEqual(seen("Supervisor", true), { cost: false, version: 2 });
  assert.equal(seen("Manager", true)?.cost, true);
});

/** The signed-in app's hook, kept on screen while what it is given changes. */
function app(t: TestContext, start: Record<string, unknown>) {
  const scenes = { key: phone(), other: phone() };
  const stores: Store[] = [];
  const { db, pull } = database(t);
  const device = { confirmedRecords: db.confirmedRecords.bind(db) };
  const mounted = mount(
    {
      platform: "ios",
      fontScale: 1,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
      mayBeEmpty: true,
    },
    "approvals/useApprovals.ts",
    "useApprovals",
    {
      can,
      labourSeen,
      approvalApi: (_: string, token: "key" | "other") => scenes[token].api,
      approvalStore: (...given: Parameters<typeof approvalStore>) => {
        const store = approvalStore(...given);
        stores.push(store);
        return store;
      },
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
      AppState: {
        currentState: "active",
        addEventListener: () => ({ remove() {} }),
      },
    },
  );
  let props: Record<string, unknown> = {
    server: "https://plant.invalid",
    token: "key",
    personId: "me",
    refreshOrders: undefined,
    siteId: SITE,
    held: ["Supervisor"],
    device,
    revision: 0,
    wholeSites: [],
    online: true,
    syncedAt: null,
    ...start,
  };
  const show = async (over: Record<string, unknown> = {}) => {
    props = { ...props, revision: Number(props.revision) + 1, ...over };
    mounted.show(() => props);
    await settle();
    const store = stores.at(-1);
    assert.ok(store);
    return store;
  };
  t.after(() => mounted.unmount());
  return { show, pull, scenes, stores };
}

test("the synced setting reaches the approvals: a reader keeps them while the site is open, and loses labour as it closes", async (t) => {
  const { show, pull, scenes } = app(t, {});
  const { server } = scenes.key;
  let store = await show();
  store.open("a");
  await settle();
  // The first download is under way: no setting yet, then no more than a page.
  pull([], true);
  await show();
  assert.match(held(store), priced);
  pull([setting(SITE, 1, true)]);
  await show({ wholeSites: [SITE, OTHER] });
  await show({ online: false });
  assert.match(held(store), priced, "an open site keeps it offline");
  await show({ online: true });
  server.evidence = (id) => evidence(id);
  server.brief = () => ({ ai_on: true, ready: true, brief: null });
  store.open("b");
  await settle();
  assert.deepEqual(listed(store.state()), []);
  pull([setting(SITE, 2, false)]);
  store = await show({ online: false });
  store.open("a");
  assert.equal(store.state().item?.approval_id, "a");
  assert.equal(listed(store.state()), "missing");
  assert.doesNotMatch(held(store), priced);
});

test("a site with no setting closes labour once it is whole, never before", async (t) => {
  const { show, pull, scenes } = app(t, {});
  const store = await show();
  store.open("a");
  await settle();
  pull([], true);
  await show({ online: false });
  assert.match(held(store), priced);
  pull();
  await show({ wholeSites: [OTHER] });
  assert.match(held(store), priced, "another site being whole says nothing");
  await show({ wholeSites: [SITE, OTHER] });
  assert.doesNotMatch(held(store), priced);
  assert.ok(scenes.key.asked.length > 0);
});

test("a Manager keeps what they fetched when the site closes, until the role goes", async (t) => {
  const { show, pull } = app(t, { held: ["Manager"] });
  pull([setting(SITE, 1, true)]);
  const store = await show({ wholeSites: [SITE] });
  store.open("a");
  await settle();
  pull([setting(SITE, 2, false)]);
  await show({ online: false });
  assert.match(held(store), priced);
  assert.equal(lines(store.state()), 3);
  await show({ held: ["Supervisor"] });
  assert.equal(store.state().evidence, null);
  store.open("a");
  assert.equal(store.state().item, null);
});

test("another account or site starts with nothing, and a late answer for the first never reaches it", async (t) => {
  for (const other of [
    { token: "other", personId: "you" },
    { siteId: OTHER },
    { server: "https://other.invalid" },
  ]) {
    const { show, pull, scenes, stores } = app(t, {});
    pull([setting(SITE, 1, true), setting(OTHER, 1, false)]);
    const first = await show({ wholeSites: [SITE, OTHER] });
    first.open("a");
    await settle();
    assert.match(held(first), priced);
    const slow = later();
    const written = later();
    scenes.key.server.evidence = () => slow.promise;
    void first.load();
    await settle();
    // B's brief is on its way as they leave, and so is A's evidence.
    scenes.key.server.brief = () => written.promise;
    if (other.siteId) {
      scenes.key.server.evidence = (id) => evidence(id, { similar: [work(2)] });
      first.open("b");
      await settle();
      assert.equal(lines(first.state()), "awaited");
    }
    const second = await show({ ...other, online: false });
    assert.notEqual(second, first);
    assert.equal(stores.length, 2);
    slow.resolve(evidence("a", { similar: [work(1)] }));
    written.resolve(brief("b"));
    await settle();
    for (const store of [first, second]) {
      store.open("a");
      assert.equal(store.state().item, null);
      assert.equal(store.state().evidence, null);
    }
  }
});

test("SignedIn hands the hook its own database, and calls a site whole only after a finished sync", () => {
  const source = readFileSync(
    new URL("../src/SignedIn.tsx", import.meta.url),
    "utf8",
  );
  const call = /useApprovals\(\{([\s\S]*?)\n {2}\}\);/.exec(source)?.[1] ?? "";
  assert.match(call, /device: ready \? store\.current : null,/);
  assert.match(call, /\brevision,\s+wholeSites,/);
  assert.match(
    source,
    /onSynced: \(\) => \{\s*setWholeSites\(Object\.keys\(opened\.cursors\(\)\)\);/,
  );
  assert.match(source, /store\.current = opened;\s*setWholeSites\(\[\]\);/);
  assert.equal(source.split("setWholeSites(").length, 3);
});
