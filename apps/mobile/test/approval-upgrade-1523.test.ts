import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
  AUTOMATIC_READ_HEADER,
  can,
  countUnread,
  type NotificationView,
  type SavedNotifications,
  UPGRADE_PAGE_SIZE,
} from "@hum/session";
import { approvalApi } from "../src/approvals/api.ts";
import type { Fetch } from "../src/auth/api.ts";
import { feedState } from "../src/inbox/notification-feed.ts";
import {
  inboxBadge,
  summaryFeed,
  summaryRows,
} from "../src/inbox/notifications.ts";
import { notificationsTransport } from "../src/inbox/notifications-api.ts";
import { createPhoneInbox } from "../src/inbox/phone-inbox.ts";
import {
  upgradeJourney,
  upgradeList,
  upgradeReader,
} from "../src/inbox/upgrade-orders.ts";
import { mount } from "./render-bar.ts";

// Keep the server's TypeScript project out of the phone's. These fixtures
// start Hum on PostgreSQL and deliver its events to a fake relay.
const a = await import("../../server/test/approval-harness.ts" as string);
const before = await import("../../server/test/approval-before.ts" as string);
const calls = await import("../../server/test/approval-calls.ts" as string);
const post = await import("../../server/test/approval-post.ts" as string);
const { sumUpUpgrade } = await import(
  "../../server/src/approval-summary.ts" as string
);
const server = "https://hum.test";
const send: Fetch = (url, init) => a.h.app.request(url, init);

const pending = new Set<Promise<Response>>();
async function settled() {
  await new Promise<void>((resolve) => setImmediate(resolve));
  while (pending.size) await Promise.allSettled([...pending]);
}
afterEach(settled);
beforeEach(async () => {
  post.world.now = () => new Date();
  await post.settle();
});

async function upgrade(n: number, rule = {}) {
  await a.rule("Before", rule);
  const ids: string[] = [];
  for (let i = 0; i < n; i++)
    ids.push(await before.madeBefore(null, { title: `Safety cover ${i}` }));
  await before.upgrade();
  await sumUpUpgrade(a.h.appPool);
  await post.dispatch();
  return ids;
}

async function queue(who = "Manager") {
  const answer = await approvalApi(server, a.tokens.get(who), {
    fetch: send,
  }).queue(a.site, "me");
  assert.ok(answer.kind === "ok");
  return answer.value.items.map((item) => item.work_order.id);
}

async function phone(
  token: string = a.tokens.get("Manager"),
  site: string = a.site,
) {
  let fetch: Fetch = send;
  const paths: string[] = [];
  const shelf: SavedNotifications[] = [];
  const options = {
    fetch: (url: string, init: RequestInit) => {
      paths.push(url);
      const reply = fetch(url, init);
      pending.add(reply);
      return reply.finally(() => pending.delete(reply));
    },
  };
  const inbox = createPhoneInbox({
    siteId: site,
    transport: notificationsTransport(server, token, options),
    shelf: { read: () => null, write: (view) => shelf.push(view) },
  });
  inbox.setOnline(true);
  const refreshed = () =>
    new Promise<void>((resolve) => {
      const stop = inbox.subscribe(() => {
        const v = inbox.snapshot();
        if (v.waiting && !v.loading && v.load === "loaded") {
          stop();
          resolve();
        }
      });
      inbox.refresh();
    });
  await refreshed();
  const row: NotificationView =
    inbox.snapshot().rows.find((r) => r.kind === "approval_upgrade_summary") ??
    assert.fail("missing summary");
  let queues = 0;
  const store = upgradeList(
    upgradeReader(server, token, options),
    inbox.refresh,
    () => queues++,
  );
  store.connect(true);
  function counts() {
    const { rows, unread } = inbox.snapshot();
    const approvals = inbox.approvals()?.count;
    return {
      rows: rows.length,
      unread,
      approvals,
      badge: inboxBadge({
        needsReview: 0,
        requestsWaiting: 0,
        unread: unread.count,
        approvals,
      }),
    };
  }
  return {
    inbox,
    refreshed,
    row,
    store,
    counts,
    paths,
    shelf,
    queues: () => queues,
    intercept: (read: Fetch) => {
      fetch = read;
    },
  };
}

for (const n of [1, 2, 25, 26, 60]) {
  it(`pages all ${n} live orders without changing the feed, badge or saved titles`, async () => {
    await upgrade(n);
    const { store, row, counts, paths, shelf, intercept } = await phone();
    const was = counts();
    const headers: string[] = [];
    intercept((url, init) => {
      headers.push(new Headers(init.headers).get(AUTOMATIC_READ_HEADER) ?? "");
      return send(url, init);
    });
    await store.toggle(row);
    assert.equal(
      store.snapshot()?.orders.length,
      Math.min(n, UPGRADE_PAGE_SIZE),
    );
    while (store.snapshot()?.next) await store.more();
    assert.equal(store.snapshot()?.count, n);
    assert.deepEqual(
      store.snapshot()?.orders.map((o) => o.id),
      await queue(),
    );
    assert.deepEqual(headers, Array(Math.ceil(n / 25)).fill("1"));
    assert.deepEqual(counts(), was);
    assert.equal(
      paths.some(
        (p) =>
          p.includes("opened=") || p.includes("/read") || p.includes("/seen"),
      ),
      false,
    );
    assert.doesNotMatch(JSON.stringify(shelf), /Safety cover/);
    const order = store.snapshot()?.orders[0] ?? assert.fail();
    for (const saved of [true, false]) {
      const target = store.target(order, () => saved);
      assert.ok(target && target.kind !== "none");
      assert.deepEqual(
        [target.kind, target.table, target.id, target.siteId],
        [saved ? "open" : "fetch", "work_order", order.id, a.site],
      );
    }
    await store.toggle(row);
    assert.equal(
      store.target(order, () => true),
      null,
    );
    assert.deepEqual(store.snapshot()?.orders, []);
    assert.deepEqual(counts(), was);
    assert.equal(
      (await a.h.pool.query("SELECT 1 FROM work_order_approval_told")).rowCount,
      0,
    );
  });
}

it("keeps the first page on failure, retries once and removes a decision at the cursor", async () => {
  await upgrade(26);
  const { store, row, intercept } = await phone(a.tokens.get("Supervisor"));
  await store.toggle(row);
  const first = store.snapshot()?.orders;
  const boundary = first?.at(-1)?.id ?? assert.fail();
  assert.ok(store.snapshot()?.next);
  intercept(async () => new Response(null, { status: 503 }));
  await store.more();
  assert.equal(store.snapshot()?.state, "failed");
  assert.deepEqual(store.snapshot()?.orders, first);
  await calls.good(calls.approve("Manager", boundary));
  intercept(send);
  await Promise.all([store.more(), store.more()]);
  assert.deepEqual(
    store.snapshot()?.orders.map((o) => o.id),
    await queue("Supervisor"),
  );
  assert.equal(store.snapshot()?.count, 25);
  assert.equal(store.snapshot()?.next, null);
});

it("opens afresh for a role holder, drops reassigned work and refreshes the vanished row", async () => {
  const holder = await calls.someone("Extra Sample", "Manager");
  const ids = await upgrade(2, {
    approver_role: "Manager",
    approver_person_id: null,
  });
  const { store, row, paths, inbox } = await phone(
    holder.by.authorization.slice(7),
  );
  await store.toggle(row);
  assert.equal(store.snapshot()?.count, 2);
  for (const [i, id] of ids.entries()) {
    await store.toggle(row);
    await calls.good(calls.reassign("Admin", id, a.id("Planner")));
    await store.toggle(row);
    assert.equal(store.snapshot()?.orders.length, 1 - i);
    if (!i) assert.equal(store.snapshot()?.count, 1);
  }
  assert.equal(store.snapshot()?.state, "gone");
  if (inbox.snapshot().loading)
    await new Promise<void>((resolve) => {
      const stop = inbox.subscribe(() => {
        if (!inbox.snapshot().loading) {
          stop();
          resolve();
        }
      });
    });
  assert.ok(!inbox.snapshot().rows.some((r) => r.id === row.id));
  assert.ok(paths.filter((p) => p.includes("filter=all")).length >= 2);
});

it("clears the previous opening for unsupported, malformed and zero answers; offline retries", async () => {
  await upgrade(1);
  const { store, row, queues, intercept, paths } = await phone();
  store.connect(false);
  await store.toggle(row);
  assert.equal(store.snapshot()?.state, "failed");
  store.connect(true);
  await store.more();
  for (const reply of [
    new Response("404 Not Found", { status: 404 }),
    Response.json({ error: "not_found", details: true }, { status: 404 }),
    new Response("<html>"),
    Response.json({}),
  ]) {
    const old = store.snapshot()?.orders[0] ?? assert.fail();
    await store.toggle(row);
    intercept(async (url, init) =>
      url.includes("/work-orders?") ? reply : send(url, init),
    );
    await store.toggle(row);
    assert.equal(store.snapshot()?.state, "folded");
    assert.equal(
      store.target(old, () => true),
      null,
    );
    intercept(send);
    await store.toggle(row);
  }
  assert.equal(queues(), 4);
  assert.equal(
    paths.some((p) => p.includes("opened=")),
    false,
  );
  await store.toggle(row);
  intercept(async (url, init) =>
    url.includes("/work-orders?")
      ? Response.json({ count: 0, orders: [], next: null })
      : send(url, init),
  );
  await store.toggle(row);
  assert.equal(store.snapshot()?.state, "gone");
  assert.equal(queues(), 4);
});

it("a slow page loses to folding, reopening, site switch, sign-out or losing the role", async () => {
  const ids = await upgrade(2);
  const { store, row, intercept, inbox } = await phone();
  async function slow() {
    const sent = Promise.withResolvers<void>();
    const hold = Promise.withResolvers<void>();
    intercept(async (url, init) => {
      const reply = await send(url, init);
      sent.resolve();
      await hold.promise;
      return reply;
    });
    const done = store.toggle(row);
    await sent.promise;
    intercept(send);
    return async () => {
      hold.resolve();
      await done;
    };
  }
  const release = await slow();
  await store.toggle(row);
  assert.equal(store.snapshot()?.state, "folded");
  await calls.good(calls.approve("Manager", ids[0]));
  await store.toggle(row);
  await release();
  assert.equal(store.snapshot()?.count, 1);
  await store.toggle(row);
  const next = await slow();
  inbox.setSite(crypto.randomUUID());
  store.reconcile(inbox.snapshot().rows);
  await next();
  assert.equal(store.snapshot(), null);
  const last = await slow();
  inbox.dispose();
  store.close();
  await last();
  assert.equal(store.snapshot(), null);
});

it("isolates two sites and denies ended access", async () => {
  const holder = await calls.someone("Other Sample", "Manager");
  const { createRecord } = await import(
    "../../../packages/db/src/index.ts" as string
  );
  const { id: other } = await a.h.createSite(
    "Other Plant",
    [holder.person, a.id("Supervisor")],
    ["Manager"],
  );
  const location = await a.writeAs(a.h.admin, (tx: unknown) =>
    createRecord(tx, "location", { site_id: other, name: "Line 9" }),
  );
  const path = `/api/sites/${other}/approval-rules`;
  await a.ok(a.call("Admin", "PATCH", path, { on: true }));
  await a.ok(
    a.call("Admin", "POST", path, {
      name: "Everything",
      work_type: null,
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: holder.person,
      approver_role: null,
      backup_person_id: a.id("Supervisor"),
      forbid_own_request: false,
    }),
  );
  const there = await before.madeBefore(null, {
    site_id: other,
    asset_id: null,
    location_id: location.id,
  });
  const ids = await upgrade(1, { approver_person_id: holder.person });
  const token = holder.by.authorization.slice(7);
  const left = await phone(token);
  const right = await phone(token, other);
  await left.store.toggle(left.row);
  await right.store.toggle(right.row);
  assert.deepEqual(
    left.store.snapshot()?.orders.map((o) => o.id),
    ids,
  );
  assert.deepEqual(
    right.store.snapshot()?.orders.map((o) => o.id),
    [there],
  );
  await left.store.toggle(left.row);
  await left.store.toggle({ ...left.row, site_id: other });
  assert.equal(left.store.snapshot()?.state, "gone");
  const journey = upgradeJourney();
  journey.leave(right.store, there, a.site, (site) => site === other);
  assert.equal(right.store.snapshot(), null);
  assert.deepEqual(journey.arrive(other, true, true), {
    kind: "open",
    order: there,
  });
  const back = journey.arrive(other, true, true);
  assert.ok(back?.kind === "back" && back.id === right.row.id);
  await right.store.reopen(right.row, back.order);
  assert.equal(right.store.snapshot()?.focus?.order, there);
  await right.store.toggle(right.row);
  await a.endAccess(holder.person);
  await right.store.toggle(right.row);
  assert.equal(right.store.snapshot(), null);
});
it("the mounted phone drops a slow response across a role, site, session or sign-out change", async () => {
  await upgrade(1);
  const { row } = await phone();
  for (const change of [
    { held: ["Viewer"] },
    { held: ["Planner"] },
    {
      notifications: {
        accessLost: true,
        refresh: assert.fail,
        state: { saved: { rows: [row] } },
      },
    },
    { siteId: crypto.randomUUID() },
    { token: "next" },
    { personId: a.id("Supervisor") },
    { server: "https://other.test" },
    null,
  ]) {
    const sent = Promise.withResolvers<void>();
    const hold = Promise.withResolvers<void>();
    let current!: ReturnType<typeof upgradeList>;
    let visit!: ReturnType<typeof upgradeJourney>;
    const page = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 320,
        mayBeEmpty: true,
        sync: { kind: "synced", ago: "just-now" },
      },
      "approvals/useApprovals.ts",
      "useApprovals",
      {
        can,
        upgradeJourney: () => {
          visit = upgradeJourney();
          return visit;
        },
        useSyncExternalStore: (_: unknown, snapshot: () => unknown) =>
          snapshot(),
        AppState: {
          currentState: "background",
          addEventListener: () => ({ remove() {} }),
        },
        approvalApi: () => ({}),
        approvalStore: () => ({
          state: () => ({}),
          activate() {},
          setRoles() {},
          setLabour() {},
          connect() {},
        }),
        upgradeReader: (server: string, token: string) =>
          upgradeReader(server, token, {
            fetch: async (url, init) => {
              const response = await send(url, init);
              sent.resolve();
              await hold.promise;
              return response;
            },
          }),
        upgradeList: (...options: Parameters<typeof upgradeList>) => {
          current = upgradeList(...options);
          return current;
        },
      },
    );
    const props = {
      server,
      token: a.tokens.get("Manager"),
      personId: a.id("Manager"),
      siteId: a.site,
      held: ["Manager", "Planner"],
      online: true,
      syncedAt: null,
      notifications: {
        refresh: assert.fail,
        state: { saved: { rows: [row] } },
      },
    };
    try {
      page.show(() => props);
      const original = current;
      const done = original.toggle(row);
      await sent.promise;
      const originalVisit = visit;
      page.show(() => ({
        ...props,
        held: ["Planner", "Manager"],
        syncedAt: 1,
      }));
      assert.equal(original, current);
      assert.equal(original.snapshot()?.state, "loading");
      const sample = changing(1, async () => ({
        count: 1,
        orders: [link("job")],
        next: null,
      }));
      await sample.store.toggle(sample.row);
      originalVisit.leave(sample.store, "job", "elsewhere", () => true);
      if (change) page.show(() => ({ ...props, ...change }));
      else page.unmount();
      hold.resolve();
      await done;
      assert.equal(original.snapshot(), null);
      assert.equal(current.snapshot(), null);
      if (change?.siteId)
        assert.equal(originalVisit.arrive(change.siteId, true, true), null);
      assert.equal(originalVisit.arrive("site", true, true), null);
    } finally {
      page.unmount();
    }
  }
});

// Synthetic pages force transitions (including growth) that one immutable
// upgrade grant cannot produce on demand.
function changing(count: number, read: Parameters<typeof upgradeList>[0]) {
  const row = {
    id: "summary",
    site_id: "site",
    kind: "approval_upgrade_summary",
    what: { params: { count } },
  } as NotificationView;
  const store = upgradeList(
    read,
    () => {},
    () => {},
  );
  store.connect(true);
  return { row, store };
}
const link = (id: string) => ({ id, code: null, title: `Check ${id}` });
const page = (count: number, ids: string[], next: string | null = null) => ({
  count,
  orders: ids.map(link),
  next,
});
const cursor = "request/oldest?x=1&more=+%";
it("passes an opaque cursor unchanged to the shared path", async () => {
  let path = "";
  const read = upgradeReader(server, "test", {
    fetch: async (url) => {
      path = url;
      return Response.json({
        count: 1,
        orders: [link(crypto.randomUUID())],
        next: null,
      });
    },
  });
  await read("n", "s", cursor, new AbortController().signal);
  assert.equal(new URL(path).searchParams.get("after"), cursor);
});

for (const diff of [-1, 1]) {
  it(`reloads just once when the first count changes by ${diff}, even if it moves again`, async () => {
    let reads = 0;
    const { row, store } = changing(3, async () =>
      ++reads === 1 ? page(3 + diff, ["old"]) : page(3 + 2 * diff, ["new"]),
    );
    await store.toggle(row);
    assert.equal(reads, 2);
    assert.equal(store.snapshot()?.count, 3 + 2 * diff);
    assert.deepEqual(store.snapshot()?.orders, [link("new")]);
  });
  it(`page two changes by ${diff}, keeps the old links during reload and accepts the newest count`, async () => {
    const calls: (string | null)[] = [];
    const again = Promise.withResolvers<ReturnType<typeof page>>();
    const { row, store } = changing(4, async (_id, _site, after) => {
      calls.push(after);
      if (calls.length === 1) return page(4, ["old"], cursor);
      if (calls.length === 2) return page(4 + diff, ["wrong"]);
      return again.promise;
    });
    await store.toggle(row);
    const more = store.more();
    await Promise.resolve();
    assert.equal(store.snapshot()?.count, 4 + diff);
    assert.deepEqual(store.snapshot()?.orders, [link("old")]);
    again.resolve(page(4 + 2 * diff, ["new"], "later"));
    await more;
    assert.deepEqual(calls, [null, cursor, null]);
    assert.deepEqual(store.snapshot()?.orders, [link("new")]);
    assert.equal(store.snapshot()?.count, 4 + 2 * diff);
  });
}

it("a feed change supersedes page two in place and keeps server order and the first position", async () => {
  const old = Promise.withResolvers<ReturnType<typeof page>>();
  let calls = 0;
  const { row, store } = changing(3, async () => {
    switch (++calls) {
      case 1:
        return page(3, ["z", "x"], cursor);
      case 2:
        return old.promise;
      case 3:
        return page(4, ["z", "a"], "opaque");
      default:
        return page(4, ["a", "c", "b"]);
    }
  });
  await store.toggle(row);
  const pending = store.more();
  await store.reconcile([
    { ...row, what: { ...row.what, params: { count: 4 } } },
  ]);
  assert.equal(store.snapshot()?.state, "ready");
  await store.more();
  old.resolve(page(3, ["late"]));
  await pending;
  assert.deepEqual(
    store.snapshot()?.orders.map((o) => o.id),
    ["z", "a", "c", "b"],
  );
  assert.equal(calls, 4);
});

it("a page two retry keeps its cursor and a terminal answer removes every link", async () => {
  await upgrade(26);
  const live = await phone();
  await live.store.toggle(live.row);
  const firstPage = live.store.snapshot() ?? assert.fail();
  assert.ok(firstPage.next);
  for (const status of [401, 403, 404, "old"] as const) {
    const paths: (string | null)[] = [];
    const store = upgradeList(
      upgradeReader(server, "test", {
        fetch: async (url) => {
          paths.push(new URL(url).searchParams.get("after"));
          if (paths.length === 1) return Response.json(firstPage);
          if (paths.length === 2) return new Response(null, { status: 502 });
          return status === "old"
            ? new Response("404 Not Found", { status: 404 })
            : Response.json({ error: "not_found" }, { status });
        },
      }),
      () => {},
      () => {},
    );
    const { row } = changing(26, assert.fail);
    store.connect(true);
    await store.toggle(row);
    const first = store.snapshot()?.orders[0] ?? assert.fail();
    await store.more();
    assert.equal(store.snapshot()?.orders[0], first);
    await store.more();
    assert.deepEqual(paths, [null, firstPage.next, firstPage.next]);
    assert.ok(!store.snapshot()?.orders.length);
    assert.equal(
      store.target(first, () => true),
      null,
    );
  }
});
it("Back reads only as far as the linked order and a later decision sends focus to the count", async () => {
  await upgrade(60);
  const { store, row, paths, counts } = await phone();
  const before = counts();
  await store.toggle(row);
  await store.more();
  const order = store.snapshot()?.orders[28] ?? assert.fail();
  const stale = store.more();
  store.close();
  const start = paths.length;
  const returning = store.reopen(row, order.id);
  assert.equal(store.snapshot()?.state, "loading");
  assert.deepEqual(store.snapshot()?.orders, []);
  await returning;
  await stale;
  assert.equal(paths.length - start, 2);
  assert.equal(store.snapshot()?.orders.length, 50);
  assert.equal(store.snapshot()?.focus?.order, order.id);
  assert.deepEqual(counts(), before);
  store.close();
  await calls.good(calls.approve("Supervisor", order.id));
  await store.reopen(row, order.id);
  assert.equal(store.snapshot()?.focus?.order, null);
  assert.ok(!store.snapshot()?.orders.some((o) => o.id === order.id));
  assert.equal(store.snapshot()?.count, 59);
  assert.ok(
    !paths.some((path) => path.includes("opened=") || path.includes("/read")),
  );
});

it("Back offline has no remembered titles, retries, then drops a gone summary", async () => {
  const [id] = await upgrade(1);
  const { store, row } = await phone();
  await store.toggle(row);
  store.close();
  store.connect(false);
  await store.reopen(row, id ?? assert.fail());
  assert.equal(store.snapshot()?.state, "failed");
  assert.deepEqual(store.snapshot()?.orders, []);
  store.connect(true);
  await store.more();
  assert.equal(store.snapshot()?.focus?.order, id);
  store.close();
  await calls.good(calls.approve("Supervisor", id));
  await store.reopen(row, id ?? assert.fail());
  assert.equal(store.snapshot()?.state, "gone");
  assert.deepEqual(store.snapshot()?.orders, []);
});

it("a late page two from before leaving cannot overwrite a fresh return", async () => {
  const late = Promise.withResolvers<ReturnType<typeof page>>();
  let reads = 0;
  const { row, store } = changing(2, async () => {
    if (++reads === 1) return page(2, ["a"], cursor);
    if (reads === 2) return late.promise;
    return page(2, ["b", "a"]);
  });
  await store.toggle(row);
  const more = store.more();
  store.close();
  await store.reopen(row, "a");
  late.resolve(page(2, ["stale"]));
  await more;
  assert.deepEqual(
    store.snapshot()?.orders.map((o) => o.id),
    ["b", "a"],
  );
  assert.equal(store.snapshot()?.focus?.order, "a");
});
it("an abandoned or refused site switch cannot open an order on a later visit", async () => {
  const { row, store } = changing(1, async () => page(1, ["job"]));
  const journey = upgradeJourney();
  await store.toggle(row);
  assert.equal(
    journey.leave(store, "job", "elsewhere", () => false),
    false,
  );
  assert.equal(journey.arrive("site", true, true), null);
  assert.equal(
    journey.leave(store, "job", "elsewhere", () => true),
    false,
  );
  assert.equal(journey.arrive("elsewhere", true, true), null);
  assert.equal(journey.arrive("site", true, true), null);
  for (const [site, tab] of [
    ["another", true],
    ["site", false],
  ] as const) {
    await store.toggle(row);
    assert.equal(journey.leave(store, "job", "site", assert.fail), true);
    assert.equal(journey.arrive(site, tab, true), null);
    assert.equal(journey.arrive("site", true, true), null);
  }
});

it("a return through Review or fetching waits for the Inbox and keeps just the origin ids", async () => {
  const { row, store } = changing(1, async () => page(1, ["job"]));
  const journey = upgradeJourney();
  await store.toggle(row);
  const selected: string[] = [];
  journey.leave(store, "job", "elsewhere", (site) => {
    selected.push(site);
    return true;
  });
  assert.deepEqual(selected, ["site"]);
  assert.equal(store.snapshot(), null);
  assert.deepEqual(journey.arrive("site", true, true), {
    kind: "open",
    order: "job",
  });
  for (let i = 0; i < 3; i++)
    assert.equal(journey.arrive("site", true, false), null);
  assert.deepEqual(journey.arrive("site", true, true), {
    kind: "back",
    site: "site",
    id: "summary",
    order: "job",
  });
  assert.equal(journey.arrive("site", true, true), null);
});

it("losing access after the first page clears every real link", async () => {
  const holder = await calls.someone("Departing Sample", "Manager");
  await upgrade(26, { approver_person_id: holder.person });
  const { store, row } = await phone(holder.by.authorization.slice(7));
  await store.toggle(row);
  const link = store.snapshot()?.orders[0] ?? assert.fail();
  await a.endAccess(holder.person);
  await store.more();
  assert.equal(store.snapshot(), null);
  assert.equal(
    store.target(link, () => true),
    null,
  );
});

it("the same visible rows supply Mark all read and the unread badge during warm-up or access loss", async () => {
  await upgrade(1);
  const { inbox, row } = await phone();
  const saved = feedState(inbox.snapshot()).saved ?? assert.fail();
  for (const upgrades of [
    undefined,
    { list: null },
    { list: { id: row.id, state: "gone", count: 1 } },
  ]) {
    const feed = summaryFeed({ state: { saved }, upgrades });
    const badge = feed?.state.saved.rows ?? [];
    const visible = summaryRows(saved.rows, upgrades);
    assert.deepEqual(
      visible.map((r) => r.id),
      badge.map((r) => r.id),
    );
    assert.equal(countUnread(badge), visible.filter((r) => r.unread).length);
    assert.equal(
      badge.some((r) => r.id === row.id),
      upgrades?.list === null,
    );
  }
});

it("a real page two after signal loss asks again with the same cursor", async () => {
  await upgrade(26);
  const { row, store, intercept, paths } = await phone();
  await store.toggle(row);
  intercept(async () => {
    throw new Error("offline");
  });
  await store.more();
  const failed = paths.at(-1);
  assert.ok(failed?.includes("after="));
  assert.equal(store.snapshot()?.orders.length, 25);
  intercept(send);
  await store.more();
  assert.equal(paths.at(-1), failed);
  assert.equal(store.snapshot()?.orders.length, 26);
});

it("a focused link on page two stays mounted through a count change", async () => {
  const pending = Promise.withResolvers<ReturnType<typeof page>>();
  let reads = 0;
  const { row, store } = changing(2, async () => {
    switch (++reads) {
      case 1:
        return page(2, ["old"], cursor);
      case 2:
        return page(2, ["focused"]);
      case 3:
        return page(3, ["new"], "second");
      default:
        return pending.promise;
    }
  });
  await store.toggle(row);
  await store.more();
  store.focus("focused", true);
  const reload = store.reconcile([
    { ...row, what: { ...row.what, params: { count: 3 } } },
  ]);
  await Promise.resolve();
  assert.deepEqual(store.snapshot()?.orders, [link("old"), link("focused")]);
  pending.resolve(page(3, ["focused", "later"]));
  await reload;
  assert.deepEqual(store.snapshot()?.orders, [
    link("new"),
    link("focused"),
    link("later"),
  ]);
  assert.equal(store.snapshot()?.focus, undefined);
});

it("matches Approvals by request time with approval IDs breaking a tie across pages", async () => {
  const jobs = await upgrade(27);
  const client = await a.h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      `WITH ranked AS (
         SELECT id, row_number() OVER (ORDER BY work_order_id DESC) AS n
         FROM work_order_approval WHERE work_order_id = ANY($1::uuid[])
       )
       UPDATE work_order_approval a SET created_at =
         date_trunc('milliseconds', now()) - interval '1 minute' +
         least(r.n, 25) * interval '1 microsecond'
       FROM ranked r WHERE r.id = a.id`,
      [jobs],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  const expected = (
    await a.h.pool.query(
      "SELECT work_order_id FROM work_order_approval WHERE work_order_id = ANY($1::uuid[]) ORDER BY created_at, id",
      [jobs],
    )
  ).rows.map((r: { work_order_id: string }) => r.work_order_id);
  assert.deepEqual(await queue(), expected);
  const { store, row } = await phone();
  await store.toggle(row);
  assert.deepEqual(
    store.snapshot()?.orders.map((o) => o.id),
    expected.slice(0, 25),
  );
  await store.more();
  assert.deepEqual(
    store.snapshot()?.orders.map((o) => o.id),
    expected,
  );
});

for (const trigger of ["later page", "feed refresh"]) {
  it(`detects a same-count reassignment on a ${trigger}`, async () => {
    await upgrade(27);
    const [one, two] = await queue();
    assert.ok(one && two);
    await calls.good(calls.reassign("Admin", one, a.id("Planner")));
    const { store, row, refreshed, inbox, paths } = await phone();
    await store.toggle(row);
    assert.equal(store.snapshot()?.orders[0]?.id, two);
    await calls.good(calls.reassign("Admin", two, a.id("Planner")));
    await calls.good(calls.reassign("Admin", one, a.id("Manager")));
    if (trigger === "later page") await store.more();
    else {
      await refreshed();
      await store.reconcile(inbox.snapshot().rows, true);
    }
    assert.equal(
      paths.filter((p) => p.includes("/work-orders?")).length,
      trigger === "later page" ? 3 : 2,
    );
    assert.equal(store.snapshot()?.orders[0]?.id, one);
    assert.equal(store.snapshot()?.count, 26);
    assert.deepEqual(
      store.snapshot()?.orders.map((o) => o.id),
      (await queue()).slice(0, 25),
    );
    assert.ok(
      !paths.some(
        (p) =>
          p.includes("/read") || p.includes("opened=") || p.includes("/seen"),
      ),
    );
  });
}

it("a failed replacement removes unverified links and retries at the start", async () => {
  const reads: (string | null)[] = [];
  const { row, store } = changing(2, async (_id, _site, after) => {
    reads.push(after);
    if (reads.length === 1) return page(2, ["old"], cursor);
    if (reads.length === 2) return "failed";
    return page(1, ["new"]);
  });
  await store.toggle(row);
  store.focus("old", true);
  await store.reconcile([
    { ...row, what: { ...row.what, params: { count: 1 } } },
  ]);
  assert.deepEqual(store.snapshot()?.orders, []);
  assert.equal(store.snapshot()?.focus?.order, null);
  assert.equal(store.snapshot()?.state, "failed");
  await store.more();
  assert.deepEqual(reads, [null, null, null]);
  assert.deepEqual(store.snapshot()?.orders, [link("new")]);
});

it("Show more focuses the first addition once unless focus moved", async () => {
  const hold = Promise.withResolvers<ReturnType<typeof page>>();
  const { row, store } = changing(4, async (_id, _site, after) =>
    after === null
      ? page(4, ["first"], cursor)
      : after === cursor
        ? page(4, ["first", "second", "third"], "last")
        : hold.promise,
  );
  await store.toggle(row);
  assert.equal(store.snapshot()?.focus, undefined);
  await store.more();
  assert.equal(store.snapshot()?.focus?.order, "second");
  const loading = store.more();
  store.focus("first", true);
  hold.resolve(page(4, ["last"]));
  await loading;
  assert.equal(store.snapshot()?.focus, undefined);
});

it("a feed check stays silent and runs only once, online and in view", async () => {
  const first = { ...page(2, ["present"], cursor), version: "original" };
  let calls = 0;
  const { store, row } = changing(2, async () => {
    calls++;
    return calls === 3 ? "failed" : first;
  });
  const check = () => store.reconcile([row], true);
  await store.toggle(row);
  const original = store.snapshot();
  let paints = 0;
  store.subscribe(() => paints++);
  await store.reconcile([row]);
  store.watch(false);
  await check();
  store.watch(true);
  store.connect(false);
  await check();
  store.connect(true);
  assert.equal(calls, 1);
  await check();
  await check();
  assert.equal(calls, 3);
  assert.equal(store.snapshot(), original);
  assert.equal(paints, 0);
  await store.toggle(row);
  await check();
  assert.equal(calls, 3);
});

it("background checks yield to Show more and ignore late answers after leaving", async () => {
  const first = { ...page(2, ["a"], cursor), version: "first" };
  const delayed = Promise.withResolvers<"gone">();
  const last = Promise.withResolvers<typeof first>();
  const signals: AbortSignal[] = [];
  const { store, row } = changing(2, async (_id, _site, after, signal) => {
    signals.push(signal);
    if (signals.length === 1) return first;
    if (after !== null) return last.promise;
    return delayed.promise;
  });
  await store.toggle(row);
  const poll = store.reconcile([row], true);
  const next = store.more();
  assert.equal(signals[1]?.aborted, true);
  await store.reconcile([row], true);
  assert.equal(signals.length, 3);
  assert.equal(signals[2]?.aborted, false);
  last.resolve({ ...page(2, ["b"]), version: "first" });
  await next;
  const away = store.reconcile([row], true);
  store.watch(false);
  assert.equal(signals[3]?.aborted, true);
  delayed.resolve("gone");
  await Promise.all([poll, away]);
  assert.deepEqual(store.snapshot()?.orders, [link("a"), link("b")]);
});

it("without a version the phone still pages by count", async () => {
  const calls: (string | null)[] = [];
  const { store, row } = changing(2, async (_id, _site, after) => {
    calls.push(after);
    return after === null ? page(2, ["one"], cursor) : page(2, ["two"]);
  });
  await store.toggle(row);
  await store.reconcile([row], true);
  await store.more();
  assert.deepEqual(calls, [null, cursor]);
  assert.deepEqual(store.snapshot()?.orders, [link("one"), link("two")]);
});

it("a terminal answer to a feed check clears every link", async () => {
  for (const terminal of ["denied", "gone", "unsupported"] as const) {
    let reads = 0;
    const { store, row } = changing(1, async () =>
      ++reads === 1
        ? { ...page(1, ["private"]), version: "original" }
        : terminal,
    );
    await store.toggle(row);
    await store.reconcile([row], true);
    assert.equal(store.snapshot()?.orders.length ?? 0, 0);
    assert.equal(
      store.snapshot()?.state,
      terminal === "gone"
        ? "gone"
        : terminal === "unsupported"
          ? "folded"
          : undefined,
    );
  }
});

it("a version change followed by signal loss clears stale titles, even on a late reply", async () => {
  const held = Promise.withResolvers<ReturnType<typeof page>>();
  const calls: (string | null)[] = [];
  const { store, row } = changing(2, async (_id, _site, after) => {
    calls.push(after);
    if (calls.length === 1)
      return { ...page(2, ["old"], cursor), version: "original" };
    if (calls.length === 2)
      return { ...page(2, ["new"], cursor), version: "replacement" };
    if (calls.length === 3) return held.promise;
    return { ...page(2, ["fresh", "later"]), version: "newest" };
  });
  await store.toggle(row);
  store.focus("old", true);
  const check = store.reconcile([row], true);
  await Promise.resolve();
  assert.equal(store.snapshot()?.state, "loading");
  assert.deepEqual(store.snapshot()?.orders, [link("old")]);
  store.connect(false);
  held.resolve(page(2, ["late"]));
  await check;
  assert.equal(store.snapshot()?.state, "failed");
  assert.deepEqual(store.snapshot()?.orders, []);
  assert.equal(store.snapshot()?.focus?.order, null);
  store.connect(true);
  await store.more();
  assert.deepEqual(calls, [null, null, cursor, null]);
  assert.deepEqual(store.snapshot()?.orders, [link("fresh"), link("later")]);
});

it("moving elsewhere cancels focus during a read or while the native view is measuring", async () => {
  const failure = Promise.withResolvers<"failed">();
  let reads = 0;
  const { store, row } = changing(2, async () => {
    if (++reads === 1) return page(2, ["first"], cursor);
    return failure.promise;
  });
  await store.toggle(row);
  const next = store.more();
  store.focusMoved();
  failure.resolve("failed");
  await next;
  assert.equal(store.snapshot()?.focus, undefined);
  await store.more();
  const retry = store.snapshot()?.focus ?? assert.fail();
  assert.ok(retry.retry && store.wantsFocus(retry));
  store.focusMoved();
  assert.equal(store.wantsFocus(retry), false);
});
