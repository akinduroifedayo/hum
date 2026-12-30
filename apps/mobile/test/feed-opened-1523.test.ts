import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import {
  can,
  countUnread,
  type NotificationView,
  type Role,
  type SavedNotifications,
} from "@hum/session";
import * as feedModel from "../src/inbox/notification-feed.ts";
import * as notifications from "../src/inbox/notifications.ts";
import { notificationsTransport } from "../src/inbox/notifications-api.ts";
import { createPhoneInbox } from "../src/inbox/phone-inbox.ts";
import type { useFeedOpening } from "../src/inbox/useFeedOpening.ts";
import type { useNotifications } from "../src/inbox/useNotifications.ts";
import { emptyInbox, NOW } from "./inbox-1352.ts";
import { h, mount } from "./render-bar.ts";

// Hum refuses a late offline start against a rejection only once it has told
// the person, and `opened=1` is how a phone says they looked (#1488, #1523).
// The shipped hooks run here over the real transport and the real inbox.

const row = (id: string, over: Partial<NotificationView> = {}) => ({
  id,
  site_id: "s1",
  kind: "work_assigned",
  record_table: "work_order",
  record_id: `job-${id}`,
  code: "WO-30",
  title: "Replace press seal",
  what: { kind: "work_assigned", key: "assignedToYou", params: {} },
  actor: { name: "Ola Berg", role: "Planner" },
  at: "2026-12-02T20:10:00Z",
  first_at: "2026-12-02T20:10:00Z",
  unread: true,
  update_count: 1,
  items: [],
  comment_id: null,
  ...over,
});
const waits = (count: number, oldest_at: string | null = null) => ({
  count,
  oldest_at,
  oldest_age_seconds: oldest_at ? 60 : null,
});
const none = waits(0);
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done));
};

const first = {
  server: "https://plant.invalid",
  token: "key-1",
  personId: "me",
  siteId: "s1" as string | null,
  enabled: true,
  mayReadPurchases: true,
  mayPreparePurchases: true,
  maySetUpWebhooks: true,
  mayBuildRules: true,
  online: true,
  syncedAt: 1 as number | null,
  /** The feed is what the person sees. */
  inView: true,
};

/** One phone: what it asked of Hum, and what Hum answers. The files outlast a restart. */
function phone(
  start: Partial<typeof first> = {},
  shelves = new Map<string, SavedNotifications>(),
) {
  const now = { ...first, ...start };
  const asked: { path: string; token: string | null }[] = [];
  const hum = {
    approvals: null as object | null,
    rows: [row("n1")] as object[],
    down: false,
    /** Holds back every answer whose path has this in it. */
    hold: null as string | null,
  };
  const held: (() => void)[] = [];
  const fetch = async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const path = `${url.pathname}${url.search}`;
    asked.push({ path, token: new Headers(init.headers).get("authorization") });
    const { approvals, rows, down } = hum;
    if (hum.hold !== null && path.includes(hum.hold))
      await new Promise<void>((go) => held.push(go));
    if (down) throw new Error("no signal");
    if (init.method === "POST") return Response.json({ marked: 1 });
    return Response.json(
      path.includes("/waiting")
        ? {
            requests: waits(7),
            conflicts: none,
            review: null,
            agent_proposals: null,
            approvals,
          }
        : { notifications: rows, next: null },
    );
  };
  /** The rows of every draw, the one before the inbox changes site included. */
  const drawn: string[] = [];
  const got: {
    feed?: ReturnType<typeof useNotifications>;
    opened?: ReturnType<typeof useFeedOpening>;
  } = {};
  const mounted = mount(
    {
      platform: "ios",
      fontScale: 1,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
      mayBeEmpty: true,
    },
    "approvals/ApprovalScreen.tsx",
    "Pair",
    {
      ...feedModel,
      ...notifications,
      createPhoneInbox,
      notificationsTransport: (server: string, token: string) =>
        notificationsTransport(server, token, { fetch }),
      phoneNotificationShelf: (server: string, person: string) => ({
        read: (site: string) =>
          shelves.get([server, person, site].join()) ?? null,
        write: (saved: SavedNotifications) =>
          void shelves.set([server, person, saved.siteId].join(), saved),
      }),
      useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
    },
    ["inbox/useNotifications.ts", "inbox/useFeedOpening.ts"],
  );
  /** Draws it again, as any change of state does, and waits for Hum. */
  const show = async (change: Partial<typeof first> = {}) => {
    Object.assign(now, change);
    const draw = () =>
      mounted.show((named) => ({
        children: h(() => {
          const feed = (named("useNotifications") as typeof useNotifications)(
            now,
          );
          got.feed = feed;
          drawn.push(...(feed.state.saved?.rows.map((r) => r.id) ?? []));
          got.opened = (named("useFeedOpening") as typeof useFeedOpening)(
            feed,
            now.inView,
          );
          return null;
        }),
      }));
    draw();
    // The mount can't tell one inbox from the next, so it is drawn once more.
    draw();
    await flush();
    draw();
  };
  const feed = () => got.feed ?? assert.fail("not drawn");
  return {
    hum,
    show,
    feed,
    /** A press, a way back or a tapped push that ends on the Inbox. */
    async open(change: Partial<typeof first> = {}, tryAgain = false) {
      got.opened?.({ tryAgain });
      await show(change);
    },
    async release() {
      hum.hold = null;
      for (const go of held.splice(0)) go();
      await flush();
      await show();
    },
    /** What was asked since the last look, shortest form. */
    asked: () =>
      asked
        .splice(0)
        .map(({ path }) =>
          path.replace("/api/notifications", "").replace("filter=all&", ""),
        ),
    tokens: () => asked.map(({ token }) => token),
    waitingRow: () =>
      notifications.waitingRows({
        held: ["Supervisor"],
        inbox: emptyInbox,
        requests: null,
        approvals: feed().approvals,
        now: NOW,
      })[0],
    badge: () =>
      notifications.inboxBadge({
        needsReview: 0,
        unread: 1,
        requestsWaiting: 0,
        approvals: feed().approvals?.count,
      })?.count,
    shown: () => feed().state.saved?.rows.map((r) => r.id),
    drawn: () => drawn.splice(0),
    unread: () =>
      notifications.inboxBadge({
        needsReview: 0,
        unread: countUnread(feed().state.saved?.rows ?? []),
        requestsWaiting: 0,
      })?.count ?? 0,
    unmount: mounted.unmount,
  };
}
const LIST = "?site=s1";
const COUNT = "/waiting?site=s1";
const OPENED = "?site=s1&opened=1";

it("tells Hum once for each time the person opens the feed, and counts beside it", async () => {
  const p = phone();
  await p.show();
  assert.deepEqual(p.asked(), [LIST, COUNT]);
  // The Inbox tab, back from a list or a record, a push that lands there, and
  // Try again while it shows all call this.
  for (const tryAgain of [false, false, true]) {
    await p.open({}, tryAgain);
    assert.deepEqual(p.asked(), [OPENED, COUNT]);
    // Drawn again, for whatever reason, it isn't another opening.
    await p.show();
    await p.show({ inView: false });
    await p.show({ inView: true });
    assert.deepEqual(p.asked(), []);
  }
  // The iPhone's own Try again is in the feed itself.
  p.feed().open();
  await flush();
  assert.deepEqual(p.asked(), [OPENED, COUNT]);
});

it("tells Hum nothing by any read the person didn't ask for, the Inbox in view or not", async () => {
  for (const inView of [true, false]) {
    const p = phone({ inView });
    await p.show();
    // Signing in and starting the app.
    assert.deepEqual(p.asked(), [LIST, COUNT]);
    const passive: [string, () => Promise<unknown>][] = [
      ["a sync", () => p.show({ syncedAt: 2 })],
      ["a role change", () => p.show({ mayReadPurchases: false })],
      ["the Admin role lost", () => p.show({ maySetUpWebhooks: false })],
      ["signal lost", () => p.show({ online: false })],
      ["a reconnect", () => p.show({ online: true })],
      ["a new token", () => p.show({ token: "key-2" })],
      ["another site", () => p.show({ siteId: "s2" })],
      ["the site again", () => p.show({ siteId: "s1" })],
      ["another person", () => p.show({ personId: "you", token: "key-3" })],
      ["another server", () => p.show({ server: "https://other.invalid" })],
      ["a refresh", async () => p.feed().refresh()],
      ["the counts", async () => p.feed().recount()],
      ["a read mark", async () => p.feed().markRead(["n1"])],
    ];
    for (const [what, read] of passive) {
      await read();
      await flush();
      const seen = p.asked();
      assert.equal(seen.length > 0, what !== "signal lost", what);
      assert.ok(!seen.some((path) => path.includes("opened")), what);
    }
    p.feed().recount();
    await flush();
    assert.deepEqual(p.asked(), [COUNT], "the counts alone");
  }
});

it("tells Hum nothing when the press ends on a list or a record", async () => {
  const p = phone();
  await p.show();
  p.asked();
  await p.open({ inView: false });
  assert.deepEqual(p.asked(), []);
  await p.show({ inView: true });
  assert.deepEqual(p.asked(), [], "nor later, once it closes by itself");
  // Android's message can outlast the feed on screen: that is only a read.
  await p.open({ inView: false }, true);
  assert.deepEqual(p.asked(), [LIST, COUNT]);
});

it("sends no opening made with no signal, then or on reconnecting", async () => {
  const p = phone();
  await p.show();
  await p.show({ online: false });
  p.asked();
  await p.open();
  p.feed().open();
  await flush();
  assert.deepEqual(p.asked(), []);
  await p.show({ online: true });
  assert.deepEqual(p.asked(), [LIST, COUNT]);

  // One that still waits behind a read mark as the signal goes is dropped too.
  p.hum.hold = "/read";
  p.feed().markRead(["n1"]);
  await p.open();
  assert.deepEqual(p.asked(), ["/read"]);
  await p.show({ online: false });
  await p.show({ online: true });
  await p.release();
  const after = p.asked();
  assert.ok(after.includes(LIST), String(after));
  assert.ok(!after.includes(OPENED), String(after));
});

it("lets no answer for an earlier account, server or site change anything here", async () => {
  for (const next of [
    { siteId: "s2" },
    { personId: "you", token: "key-2" },
    { server: "https://other.invalid" },
  ]) {
    const p = phone();
    await p.show();
    p.asked();
    p.hum.rows = [row("secret")];
    p.hum.approvals = waits(9);
    // An opening's list and its counts are both on their way.
    p.hum.hold = "site=s1";
    await p.open();
    assert.deepEqual(p.asked(), [OPENED, COUNT]);
    p.hum.hold = null;
    p.hum.rows = [row("n2", { site_id: null })];
    p.hum.approvals = waits(2);
    await p.show(next);
    assert.deepEqual(p.shown(), ["n2"]);
    assert.equal(p.feed().approvals?.count, 2);
    assert.ok(!p.asked().some((path) => path.includes("opened")));
    await p.release();
    assert.deepEqual(p.shown(), ["n2"], JSON.stringify(next));
    assert.equal(p.feed().approvals?.count, 2);
    if (!("siteId" in next)) continue;
    // Back at the first site, still what that site last had: none.
    p.hum.down = true;
    await p.show({ siteId: "s1" });
    assert.equal(p.feed().approvals, null);
    assert.deepEqual(p.shown(), ["n1"]);
  }
});

it("takes the Approvals row and the badge from Hum's own count, once", async () => {
  const p = phone();
  await p.show();
  assert.equal(p.waitingRow()?.id, "conflicts", "null is no row");
  assert.equal(p.badge(), 1, "and nothing added");
  for (const [approvals, sub, badge] of [
    [none, "Nothing is waiting for your approval", 1],
    [
      waits(3, new Date(NOW - 2 * 3600000).toISOString()),
      "3 waiting · oldest 2 h",
      4,
    ],
  ] as const) {
    p.hum.approvals = approvals;
    // A decision or a reassignment asks for the counts alone.
    p.feed().recount();
    await flush();
    await p.show();
    assert.equal(p.waitingRow()?.id, "approvals");
    assert.equal(p.waitingRow()?.sub, sub);
    assert.equal(p.waitingRow()?.count, approvals.count);
    assert.equal(p.badge(), badge);
  }
  // Hum's other counts are not this phone's: it keeps its own.
  assert.equal(p.waitingRow()?.tone, "neutral");
});

it("keeps the last count through a failed or offline read, for that site and account only", async () => {
  const p = phone();
  p.hum.approvals = waits(3);
  await p.show();
  p.hum.down = true;
  await p.show({ syncedAt: 2 });
  assert.equal(p.feed().approvals?.count, 3, "failed");
  await p.show({ online: false });
  assert.equal(p.feed().approvals?.count, 3, "offline");
  await p.show({ siteId: "s2" });
  assert.equal(p.feed().approvals, null, "never another site's");
  await p.show({ siteId: "s1" });
  assert.equal(p.feed().approvals?.count, 3, "still its own");
  await p.show({ personId: "you", token: "key-2" });
  assert.equal(p.feed().approvals, null, "never another person's");
  // Hum saying they have none is an answer, not a failure.
  const q = phone();
  q.hum.approvals = waits(3);
  await q.show();
  q.hum.approvals = null;
  await q.show({ syncedAt: 2 });
  assert.equal(q.waitingRow()?.id, "conflicts");
});

it("is told of an opening by the shell's own ways to the feed, and by nothing else", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  for (const way of [
    'setLater(null); if (id === "inbox") feedOpened(); };',
    "leaveInbox(() => { feedOpened(); if (origin)",
    "if (plan.scrollToTop) setScrollTopAsked((n) => n + 1); feedOpened(); }",
    "setLater(null); feedOpened({ tryAgain: true });",
    "void phoneHome?.site?.refresh(); // A tapped push closes it on its way to what it opens. if (!pressedTap) feedOpened();",
    "setInboxDetail(id); if (id === null) feedOpened();",
    "setFetching(null); feedOpened(); }}",
    "setWorkOrderOpen(null); feedOpened(); }}",
    "setFlagsOpen(null); feedOpened(); }}",
    "setTransferNotice(null); if (!pressedTap) feedOpened(); }}",
  ])
    assert.equal(shell.split(way).length, 2, way);
  assert.equal(shell.split("feedOpened(").length, 11);
  assert.doesNotMatch(shell, /feed\??\.(refresh|open)\(/);
  assert.match(
    shell,
    /const feedVisible = tab === "inbox" && !inboxPushed && !rootCovered && !screen && !accessibilityHidden; const feedOpened = useFeedOpening\(feed, feedVisible\);/,
  );
});

/** What SignedIn hands the hook for the roles held at the open site. */
const holding = (...held: Role[]) => ({
  mayReadPurchases: held.some((role) => can(role, "readPurchases")),
  maySetUpWebhooks: held.some((role) => can(role, "setUpWebhooks")),
  mayBuildRules: held.some((role) => can(role, "buildAutomationRules")),
});
const switchedOff = (id: string, over: Partial<NotificationView> = {}) =>
  row(id, {
    kind: "webhook_switched_off",
    record_table: "webhook",
    record_id: `hook-${id}`,
    code: null,
    title: "Line board",
    what: {
      kind: "webhook_switched_off",
      key: "webhookSwitchedOff",
      params: {},
    },
    actor: null,
    ...over,
  });
const feedOfAdmin = () => [switchedOff("w1"), row("n1"), switchedOff("w2")];

it("drops a webhook's notice from the open feed and badge with the Admin role, before Hum answers (#1499)", async () => {
  const p = phone(holding("Admin"));
  p.hum.rows = feedOfAdmin();
  await p.show();
  assert.deepEqual(p.shown(), ["w1", "n1", "w2"]);
  assert.equal(p.unread(), 3);
  p.asked();
  p.drawn();

  p.hum.down = true;
  await p.show(holding("Technician"));
  assert.deepEqual(p.shown(), ["n1"]);
  assert.equal(p.unread(), 1);
  assert.ok(!p.drawn().some((id) => id.startsWith("w")), "not for one draw");
  assert.deepEqual(p.asked(), [LIST, COUNT], "and it asks Hum again");

  // The role back, still no signal: nothing on the phone was thrown away.
  await p.show(holding("Technician", "Admin"));
  assert.deepEqual(p.shown(), ["w1", "n1", "w2"]);
  // Nor does another role stand in for it.
  await p.show(holding("Manager", "Storekeeper"));
  assert.deepEqual(p.shown(), ["n1"]);

  // Hum's own answer has none, and the role back brings them from Hum.
  p.hum.down = false;
  p.hum.rows = [row("n1")];
  await p.show({ syncedAt: 2 });
  p.hum.rows = feedOfAdmin();
  await p.show(holding("Admin"));
  assert.deepEqual(p.shown(), ["w1", "n1", "w2"]);
});

it("keeps an answer Hum gave the Admin out of sight once the role is gone (#1499)", async () => {
  const p = phone(holding("Admin"));
  await p.show();
  p.hum.rows = feedOfAdmin();
  p.hum.hold = LIST;
  await p.show({ syncedAt: 2 });
  p.drawn();
  // Both the earlier ask and the one the role change makes answer as before.
  await p.show(holding("Technician"));
  await p.release();
  assert.deepEqual(p.shown(), ["n1"]);
  assert.equal(p.unread(), 1);
  assert.ok(!p.drawn().some((id) => id.startsWith("w")));
});

it("reads the saved feed by the role held when the app starts again (#1499)", async () => {
  const files = new Map<string, SavedNotifications>();
  const p = phone(holding("Admin"), files);
  p.hum.rows = feedOfAdmin();
  await p.show();
  p.unmount();
  for (const [held, shown] of [
    ["Admin", ["w1", "n1", "w2"]],
    ["Technician", ["n1"]],
    ["Admin", ["w1", "n1", "w2"]],
  ] as const) {
    const again = phone({ ...holding(held), online: false }, files);
    await again.show();
    assert.deepEqual(again.shown(), shown, held);
    assert.equal(again.unread(), shown.length, held);
    assert.deepEqual(again.asked(), [], "offline");
    again.unmount();
  }
});

it("goes by the role at the open site when the site changes (#1499)", async () => {
  const p = phone(holding("Admin"));
  p.hum.rows = feedOfAdmin();
  await p.show();
  await p.show({ online: false, ...holding("Technician") });
  p.drawn();
  // An Admin at the other site sees none of the first site's, even for one draw.
  await p.show({ siteId: "s2", ...holding("Admin") });
  assert.ok(!p.drawn().some((id) => id.startsWith("w")));
  p.hum.rows = [switchedOff("w3", { site_id: "s2" })];
  await p.show({ online: true });
  assert.deepEqual(p.shown(), ["w3"]);
  await p.show({ online: false });
  await p.show({ siteId: "s1", ...holding("Technician") });
  assert.deepEqual(p.shown(), ["n1"]);
  await p.show({ siteId: "s2", ...holding("Admin") });
  assert.deepEqual(p.shown(), ["w3"]);
});

it("drops a rule's pause with the role that may build rules, and at a site where it isn't held (#1760)", async () => {
  const what = {
    kind: "automation_rule_paused" as const,
    key: "automationRulePaused",
    params: {},
  };
  const p = phone(holding("Planner"));
  p.hum.rows = [
    row("p1", {
      kind: what.kind,
      record_table: "automation_rule",
      record_id: "rule-1",
      code: null,
      what,
    }),
    row("n1"),
  ];
  await p.show();
  assert.deepEqual(p.shown(), ["p1", "n1"]);
  p.asked();
  p.drawn();
  p.hum.down = true;
  await p.show(holding("Technician"));
  assert.deepEqual(p.shown(), ["n1"]);
  assert.ok(!p.drawn().includes("p1"), "not for one draw");
  assert.deepEqual(p.asked(), [LIST, COUNT], "and it asks Hum again");
  // A Manager at the other site sees none of the first site's.
  await p.show({ siteId: "s2", ...holding("Manager") });
  assert.ok(!p.drawn().includes("p1"));
});

it("is handed the roles held at the open site by SignedIn (#1499)", () => {
  const signedIn = readFileSync(
    new URL("../src/SignedIn.tsx", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  for (const [option, action] of [
    ["mayReadPurchases", "readPurchases"],
    ["maySetUpWebhooks", "setUpWebhooks"],
    ["mayBuildRules", "buildAutomationRules"],
  ])
    assert.ok(
      signedIn.includes(
        `${option}: !guest && held.some((role) => can(role, "${action}")),`,
      ),
      option,
    );
});
