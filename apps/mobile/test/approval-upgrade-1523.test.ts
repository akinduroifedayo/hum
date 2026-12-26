import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
  AUTOMATIC_READ_HEADER,
  can,
  type NotificationView,
  type SavedNotifications,
  UPGRADE_PAGE_SIZE,
} from "@hum/session";
import type { Fetch } from "../src/auth/api.ts";
import { inboxBadge } from "../src/inbox/notifications.ts";
import { notificationsTransport } from "../src/inbox/notifications-api.ts";
import { createPhoneInbox } from "../src/inbox/phone-inbox.ts";
import { upgradeList, upgradeReader } from "../src/inbox/upgrade-orders.ts";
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
  return ids.sort();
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
    const ids = await upgrade(n);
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
      ids,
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
        [saved ? "open" : "fetch", "work_order", ids[0], a.site],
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
  const ids = await upgrade(26);
  const { store, row, intercept } = await phone(a.tokens.get("Supervisor"));
  await store.toggle(row);
  const first = store.snapshot()?.orders;
  assert.equal(store.snapshot()?.next, ids[24]);
  intercept(async () => new Response(null, { status: 503 }));
  await store.more();
  assert.equal(store.snapshot()?.state, "failed");
  assert.deepEqual(store.snapshot()?.orders, first);
  await calls.good(calls.approve("Manager", ids[24]));
  intercept(send);
  await Promise.all([store.more(), store.more()]);
  assert.deepEqual(
    store.snapshot()?.orders.map((o) => o.id),
    ids.filter((id) => id !== ids[24]),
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
  await right.store.toggle(right.row);
  await a.endAccess(holder.person);
  await right.store.toggle(right.row);
  assert.equal(right.store.snapshot(), null);
});
it("the mounted phone drops a slow response across a role, site, session or sign-out change", async () => {
  await upgrade(1);
  const { row } = await phone();
  for (const change of [
    { held: ["Technician"] },
    { siteId: crypto.randomUUID() },
    { token: "next" },
    null,
  ]) {
    const sent = Promise.withResolvers<void>();
    const hold = Promise.withResolvers<void>();
    let current!: ReturnType<typeof upgradeList>;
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
      held: ["Manager"],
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
      if (change) page.show(() => ({ ...props, ...change }));
      else page.unmount();
      hold.resolve();
      await done;
      assert.equal(original.snapshot(), null);
      assert.equal(current.snapshot(), null);
    } finally {
      page.unmount();
    }
  }
});
