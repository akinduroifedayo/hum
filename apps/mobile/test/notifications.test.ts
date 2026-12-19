import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { notificationWhat } from "@hum/session";
import { notificationCopy as copy } from "../src/inbox/copy.ts";
import {
  hasInbox,
  type Inbox,
  type InboxItem,
  type LateItem,
} from "../src/inbox/model.ts";
import { notificationFeed } from "../src/inbox/notification-feed.ts";
import {
  ageText,
  feedNotice,
  feedSections,
  filterRows,
  inboxBadge,
  kindIcon,
  parseSaved,
  recordTarget,
  rowTarget,
  rowText,
  type SavedNotifications,
  savedText,
  showEmpty,
  showSkeleton,
  unreadCount,
  updatesHeading,
  visibleNotifications,
  waitingRows,
  withRead,
} from "../src/inbox/notifications.ts";
import {
  type NotificationsApi,
  type NotificationView,
  notificationsApi,
  parseNotificationPage,
} from "../src/inbox/notifications-api.ts";
import type { RequestsInbox } from "../src/requests/model.ts";
import { reaches, tabLayout } from "../src/shell/tabs.ts";

const UTC = "UTC";
const NOW = Date.parse("2026-12-08T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function emptyInbox(over: Partial<Inbox> = {}): Inbox {
  return {
    items: [],
    needsReview: 0,
    review: [],
    sent: [],
    discardOnly: false,
    ...over,
  };
}

/** A change of mine Hum didn't apply, made `minutes` ago. */
function notApplied(id: string, minutes: number): InboxItem {
  return {
    kind: "not_applied",
    id,
    refusal: { change: { made_at: ago(minutes) } },
    record: null,
  } as unknown as InboxItem;
}

/** A late entry waiting in the Supervisor's review queue. */
function lateEntry(id: string, minutes: number): LateItem {
  return {
    id,
    entry: { client_received_at: ago(minutes), status: "open" },
    record: null,
    now: { state: null, version: 1 },
    decision: null,
  } as unknown as LateItem;
}

function requestsWaiting(...minutes: number[]): RequestsInbox {
  return {
    rows: minutes.map((m, i) => ({
      request: { id: `r${i}`, created_at: ago(m) },
      queued: null,
    })) as unknown as RequestsInbox["rows"],
    toDecide: minutes.length,
  };
}

function row(over: Partial<NotificationView> = {}): NotificationView {
  return {
    id: "n1",
    site_id: "s1",
    kind: "work_assigned",
    record_table: "work_order",
    record_id: "wo1",
    code: "WO-1042",
    title: "Boiler B-1 low water trip",
    what: { kind: "work_assigned", key: "assignedToYou", params: {} },
    actor: { name: "Priya Nair", role: "Planner" },
    at: "2026-12-08T09:41:00Z",
    first_at: "2026-12-08T09:41:00Z",
    unread: true,
    update_count: 1,
    items: [],
    ...over,
  };
}

describe("Waiting for you rows", () => {
  it("gives a Planner Requests and Conflicts and review, with the queue's age", () => {
    const rows = waitingRows({
      held: ["Planner"],
      inbox: emptyInbox(),
      requests: requestsWaiting(130, 20, 5, 1),
      now: NOW,
    });
    assert.deepEqual(
      rows.map((r) => [r.id, r.label, r.sub, r.count, r.tone]),
      [
        ["requests", "Requests", "4 waiting · oldest 2 h", 4, "neutral"],
        [
          "conflicts",
          "Conflicts and review",
          "Nothing to review",
          0,
          "neutral",
        ],
      ],
    );
    // The kit's `requested` flag (board 409-01) and the sidebar's `alert`.
    assert.deepEqual(
      rows.map((r) => r.icon),
      ["status-requested", "alert"],
    );
  });

  it("leaves a request with a decision queued here out of the count", () => {
    const requests = requestsWaiting(30, 10);
    const first = requests.rows[0];
    assert.ok(first);
    requests.rows[0] = { ...first, queued: {} as never };
    requests.toDecide = 1;
    const [r] = waitingRows({
      held: ["Planner"],
      inbox: emptyInbox(),
      requests,
      now: NOW,
    });
    assert.equal(r?.sub, "1 waiting · oldest 10 min");
    assert.equal(r?.count, 1);
  });

  it("gives a Technician only Conflicts and review", () => {
    const rows = waitingRows({
      held: ["Technician"],
      inbox: emptyInbox({ items: [notApplied("c1", 45)] }),
      requests: null,
      now: NOW,
    });
    assert.deepEqual(
      rows.map((r) => [r.id, r.sub, r.count]),
      [["conflicts", "1 waiting · oldest 45 min", 1]],
    );
  });

  it("gives a Viewer no rows, unless they hold their own refused change", () => {
    assert.deepEqual(
      waitingRows({
        held: ["Viewer"],
        inbox: emptyInbox({ discardOnly: true }),
        requests: null,
        now: NOW,
      }),
      [],
    );
    const rows = waitingRows({
      held: ["Viewer"],
      inbox: emptyInbox({
        discardOnly: true,
        items: [notApplied("c1", 60 * 50)],
      }),
      requests: null,
      now: NOW,
    });
    assert.deepEqual(
      rows.map((r) => [r.id, r.label, r.sub]),
      [["conflicts", "Conflicts and review", "1 waiting · oldest 2 d"]],
    );
  });

  it("turns a Supervisor's row crimson with the Needs review count", () => {
    const [r] = waitingRows({
      held: ["Supervisor"],
      inbox: emptyInbox({
        needsReview: 2,
        review: [lateEntry("l1", 8), lateEntry("l2", 3)],
      }),
      requests: null,
      now: NOW,
    });
    assert.equal(r?.id, "conflicts");
    assert.equal(r?.sub, "2 need review");
    assert.equal(r?.count, 2);
    assert.equal(r?.tone, "crimson");
    assert.equal(copy.needReview(1), "1 needs review");
  });

  it("says ages in minutes, hours, then days", () => {
    assert.equal(ageText(ago(0), NOW), "1 min");
    assert.equal(ageText(ago(59), NOW), "59 min");
    assert.equal(ageText(ago(60 * 47), NOW), "47 h");
    assert.equal(ageText(ago(60 * 72), NOW), "3 d");
  });
});

describe("the Inbox tab badge", () => {
  it("is crimson with the Needs review count while anything needs review", () => {
    assert.deepEqual(
      inboxBadge({ needsReview: 3, unread: 5, requestsWaiting: 2 }),
      {
        count: 3,
        tone: "crimson",
      },
    );
  });
  it("is otherwise neutral: unread notifications plus waiting requests", () => {
    assert.deepEqual(
      inboxBadge({ needsReview: 0, unread: 5, requestsWaiting: 2 }),
      {
        count: 7,
        tone: "neutral",
      },
    );
    // A Technician doesn't triage: their requests count is 0.
    assert.deepEqual(
      inboxBadge({ needsReview: 0, unread: 1, requestsWaiting: 0 }),
      {
        count: 1,
        tone: "neutral",
      },
    );
  });
  it("is gone at 0", () => {
    assert.equal(
      inboxBadge({ needsReview: 0, unread: 0, requestsWaiting: 0 }),
      null,
    );
  });
});

describe("the feed", () => {
  it("groups Today and Earlier by the site's day, newest first", () => {
    const rows = [
      row({ id: "a", at: "2026-12-08T08:00:00Z" }),
      row({ id: "b", at: "2026-12-07T23:00:00Z" }),
      row({ id: "c", at: "2026-12-08T11:00:00Z" }),
    ];
    const sections = feedSections(rows, new Date(NOW), UTC);
    assert.deepEqual(
      sections.map((s) => [s.title, s.rows.map((r) => r.id)]),
      [
        ["Today", ["c", "a"]],
        ["Earlier", ["b"]],
      ],
    );
    // In Auckland it's already 9 December: only the 11:00 UTC row is today.
    assert.deepEqual(
      feedSections(rows, new Date(NOW), "Pacific/Auckland").map(
        (s) => s.rows.length,
      ),
      [1, 2],
    );
    assert.deepEqual(feedSections([], new Date(NOW), UTC), []);
  });

  it("reads a row: tag, one-line title, what happened, who · when", () => {
    const text = rowText(row(), new Date(NOW), UTC);
    assert.deepEqual(text, {
      icon: "person",
      code: "WO-1042",
      title: "Boiler B-1 low water trip",
      what: notificationWhat("work_assigned"),
      who: "Priya Nair, Planner",
      when: "09:41",
    });
    const earlier = rowText(
      row({ at: "2026-12-02T08:05:00Z", actor: null }),
      new Date(NOW),
      UTC,
    );
    assert.equal(earlier.who, "Hum");
    assert.match(earlier.when, /· 08:05$/);
  });

  it("names each kind's icon", () => {
    assert.equal(kindIcon("work_on_hold"), "hold");
    assert.equal(kindIcon("work_moved_back", "planned"), "status-planned");
    assert.equal(kindIcon("work_moved_back"), "history");
    assert.equal(kindIcon("breakdown_on_the_spot"), "downtime");
    assert.equal(kindIcon("priority_one_created"), "alert");
    assert.equal(kindIcon("equipment_flagged"), "status-requested");
    assert.equal(kindIcon("mentioned"), "at");
    assert.equal(kindIcon("work_commented"), "comment");
    assert.equal(kindIcon("work_due"), "today");
  });

  it("shows the daily PM summary from Hum, opening nothing (#524)", () => {
    const summary = row({
      kind: "pm_work_orders_summary",
      record_table: "site",
      record_id: "s1",
      code: null,
      title: "PM work orders",
      what: {
        kind: "pm_work_orders_summary",
        key: "session.notifications.what.pmWorkOrdersCreated",
        params: { count: 3 },
      },
      actor: null,
    });
    const text = rowText(summary, new Date(NOW), UTC);
    assert.equal(text.icon, "clock");
    assert.equal(text.title, "PM work orders");
    assert.equal(text.what, "3 created today");
    assert.equal(text.who, "Hum");
    assert.deepEqual(
      rowTarget(summary, () => true),
      { kind: "none" },
    );
  });

  it("folds updates to one record into `N updates`, opened in place", () => {
    const grouped = row({
      update_count: 3,
      first_at: "2026-12-08T09:39:30Z",
      items: [
        {
          what: row().what,
          actor: { name: "Priya Nair", role: "Planner" },
          at: "2026-12-08T09:41:00Z",
        },
        {
          what: { kind: "work_on_hold", key: "onHold", params: {} },
          actor: { name: "Luis Ortega", role: null },
          at: "2026-12-08T09:40:00Z",
        },
        {
          what: row().what,
          actor: { name: "Priya Nair", role: "Planner" },
          at: "2026-12-08T09:39:30Z",
        },
      ],
    });
    const text = rowText(grouped, new Date(NOW), UTC);
    assert.equal(
      text.what,
      `3 updates · latest: ${notificationWhat("work_assigned")}`,
    );
    assert.equal(text.who, "Priya Nair, Luis Ortega");
    assert.equal(updatesHeading(grouped), "3 updates within 2 minutes");
    assert.equal(
      updatesHeading(row({ update_count: 2 })),
      "2 updates within 1 minute",
    );
  });

  it("filters Unread and Mentions on the phone", () => {
    // Hum sends the open site's rows and rows with no site.
    const here = [
      row({ id: "a", unread: true }),
      row({ id: "b", unread: false }),
      row({ id: "d", site_id: null }),
      row({ id: "m", kind: "mentioned", unread: false }),
      row({ id: "c", kind: "work_commented", unread: false }),
    ];
    assert.deepEqual(
      filterRows(here, "unread").map((r) => r.id),
      ["a", "d"],
    );
    assert.deepEqual(
      filterRows(here, "all").map((r) => r.id),
      ["a", "b", "d", "m", "c"],
    );
    // A comment that mentions the reader, never one that only comments.
    assert.deepEqual(
      filterRows(here, "mentions").map((r) => r.id),
      ["m"],
    );
    assert.equal(unreadCount(here), 2);
  });

  it("opens the exact purchase order from a mention without a cached record", () => {
    const mention = row({
      kind: "mentioned",
      record_table: "purchase_order",
      record_id: "order1",
      code: null,
      title: "Example order",
    });
    assert.deepEqual(
      rowTarget(mention, () => false),
      {
        kind: "open",
        table: "purchase_order",
        id: "order1",
        code: null,
        name: "Example order",
      },
    );
    assert.deepEqual(
      recordTarget(
        { table: "purchase_order", id: "order1" },
        [mention],
        () => false,
      ),
      rowTarget(mention, () => false),
    );
  });

  it("opens purchase reapproval notices through the live purchase request", () => {
    const notice = row({
      kind: "purchase_request_needs_approval",
      record_table: "purchase_request",
      record_id: "request1",
      code: null,
      title: "Example purchase",
    });
    assert.deepEqual(
      rowTarget(notice, () => false),
      {
        kind: "open",
        table: "purchase_request",
        id: "request1",
        code: null,
        name: "Example purchase",
      },
    );
  });

  it("opens the allocated order rather than its purchase request anchor", () => {
    const target = rowTarget(
      row({
        record_table: "purchase_request",
        record_id: "request-1",
        allocated_order_id: "order-2",
      }),
      () => false,
    );
    assert.equal(target.kind, "open");
    assert.ok("id" in target);
    assert.equal(target.id, "order-2");
    assert.equal(target.table, "purchase_allocated_order");
  });

  it("opens a record on the phone, and waits for one that isn't here yet", () => {
    assert.deepEqual(
      rowTarget(row(), () => true),
      {
        kind: "open",
        table: "work_order",
        id: "wo1",
        code: "WO-1042",
        name: "Boiler B-1 low water trip",
      },
    );
    assert.deepEqual(
      rowTarget(row(), () => false),
      {
        kind: "fetch",
        table: "work_order",
        id: "wo1",
        code: "WO-1042",
        name: "Boiler B-1 low water trip",
      },
    );
    assert.equal(
      copy.fetchingTitle("WO-1042"),
      "WO-1042 isn’t on this phone yet",
    );
    assert.equal(copy.fetchingPill("WO-1042"), "Fetching · WO-1042");
    assert.deepEqual(
      rowTarget(
        row({ record_table: "document", kind: "document_needs_update" }),
        () => true,
      ),
      { kind: "none" },
    );
    const mention = row({
      kind: "mentioned",
      record_table: "asset",
      record_id: "a1",
      code: "M-304",
      title: "Drive Motor M-304",
    });
    assert.deepEqual(
      rowTarget(mention, () => true),
      {
        kind: "open",
        table: "asset",
        id: "a1",
        code: "M-304",
        name: "Drive Motor M-304",
      },
    );
    assert.equal(rowTarget(mention, () => false).kind, "fetch");
  });

  it("opens a tapped push's record with its feed row's words", () => {
    const record = { table: "work_order", id: "wo1" };
    assert.deepEqual(
      recordTarget(record, [row()], () => false),
      {
        kind: "fetch",
        table: "work_order",
        id: "wo1",
        code: "WO-1042",
        name: "Boiler B-1 low water trip",
      },
    );
    // No feed row yet: the record's noun stands in.
    assert.deepEqual(
      recordTarget(record, [], () => false),
      {
        kind: "fetch",
        table: "work_order",
        id: "wo1",
        code: copy.nouns.work_order,
        name: copy.nouns.work_order,
      },
    );
    assert.equal(recordTarget(record, [], () => true).kind, "open");
    assert.deepEqual(
      recordTarget({ table: "document", id: "d1" }, [], () => true),
      { kind: "none" },
    );
  });
});

describe("feed states", () => {
  it("says offline what this phone had, and when", () => {
    assert.deepEqual(
      feedNotice({
        online: false,
        failed: false,
        savedAt: Date.parse("2026-12-08T13:20:00Z"),
        timeZone: UTC,
      }),
      {
        kind: "offline",
        line: "Showing what this phone had at 13:20. New notifications come when it reconnects.",
      },
    );
    assert.deepEqual(
      feedNotice({
        online: false,
        failed: false,
        savedAt: null,
        timeZone: UTC,
      }),
      { kind: "offline", line: "New notifications come when it reconnects." },
    );
  });

  it("shows the load error online, and nothing when all is well", () => {
    assert.deepEqual(
      feedNotice({ online: true, failed: true, savedAt: 1, timeZone: UTC }),
      { kind: "error" },
    );
    assert.equal(
      feedNotice({ online: true, failed: false, savedAt: 1, timeZone: UTC }),
      null,
    );
    assert.equal(copy.errorTitle, "Couldn’t load notifications");
    assert.equal(copy.errorBody, "Showing the ones this phone saved.");
    assert.equal(
      copy.snackbar,
      "Couldn’t refresh. Showing what this phone saved.",
    );
    assert.equal(copy.tryAgain, "Try again");
  });

  it("shows skeletons only online, after 300ms, with nothing saved", () => {
    const base = { online: true, loading: true, hasSaved: false };
    assert.equal(showSkeleton({ ...base, waitedMs: 299 }), false);
    assert.equal(showSkeleton({ ...base, waitedMs: 300 }), true);
    assert.equal(
      showSkeleton({ ...base, online: false, waitedMs: 900 }),
      false,
    );
    assert.equal(
      showSkeleton({ ...base, hasSaved: true, waitedMs: 900 }),
      false,
    );
  });

  it("says You’re up to date only when there is nothing on its way", () => {
    const none = {
      rows: 0,
      online: true,
      loading: false,
      failed: false,
      hasSaved: true,
    };
    assert.equal(showEmpty(none), true);
    assert.equal(showEmpty({ ...none, rows: 1 }), false);
    assert.equal(showEmpty({ ...none, loading: true }), false);
    assert.equal(showEmpty({ ...none, failed: true, hasSaved: false }), false);
    assert.equal(showEmpty({ ...none, online: false, hasSaved: false }), false);
    assert.equal(copy.emptyTitle, "You’re up to date");
  });
});

/** A phone's saved copy for one site kept in memory, as the file would. */
function memoryShelf(
  start: Omit<SavedNotifications, "siteId"> | null = null,
  siteId = "s1",
) {
  let text = start ? savedText({ siteId, ...start }) : null;
  return {
    read: () => parseSaved(text, siteId),
    write: (saved: SavedNotifications) => {
      text = savedText(saved);
    },
    get text() {
      return text;
    },
  };
}

function fakeApi(answers: {
  list: () => Awaited<ReturnType<NotificationsApi["list"]>>;
  markRead?: (
    ids: readonly string[],
  ) => Awaited<ReturnType<NotificationsApi["markRead"]>>;
}) {
  const reads: string[][] = [];
  const sites: string[] = [];
  const api: NotificationsApi = {
    list: async (site) => {
      sites.push(site);
      return answers.list();
    },
    markRead: async (ids) => {
      reads.push([...ids]);
      return answers.markRead
        ? answers.markRead(ids)
        : { kind: "ok", value: ids.length };
    },
  };
  return { api, reads, sites };
}

describe("the notification list on the phone", () => {
  it("keeps Hum's answer on the phone and shows it again offline", async () => {
    const shelf = memoryShelf();
    const { api, sites } = fakeApi({
      list: () => ({
        kind: "ok",
        value: { notifications: [row()], next: null },
      }),
    });
    const feed = notificationFeed({
      api,
      siteId: "s1",
      shelf,
      now: () => NOW,
    });
    await feed.refresh();
    assert.deepEqual(sites, ["s1"], "Hum is asked for the open site");
    assert.equal(feed.state().saved?.rows.length, 1);
    assert.equal(feed.state().saved?.savedAt, NOW);
    assert.equal(feed.state().saved?.siteId, "s1");

    // Next launch, no connection: the saved rows show, and the stale line names their time.
    const offline = notificationFeed({
      api: fakeApi({ list: () => ({ kind: "unreachable" }) }).api,
      siteId: "s1",
      shelf,
    });
    assert.deepEqual(
      offline.state().saved?.rows.map((r) => r.id),
      ["n1"],
    );
    assert.equal(parseSaved("not json", "s1"), null);
    assert.equal(parseSaved(null, "s1"), null);
  });

  it("never shows another site's saved list", () => {
    const saved = savedText({
      siteId: "s1",
      savedAt: 1,
      rows: [row()],
      pendingRead: [],
    });
    assert.equal(parseSaved(saved, "s2"), null);
    // The copy saved before each site kept its own held every site's rows.
    assert.equal(
      parseSaved(
        JSON.stringify({ version: 1, savedAt: 1, rows: [], pendingRead: [] }),
        "s1",
      ),
      null,
    );
    const elsewhere = notificationFeed({
      api: fakeApi({ list: () => ({ kind: "unreachable" }) }).api,
      siteId: "s2",
      shelf: { read: () => parseSaved(saved, "s1"), write: async () => {} },
    });
    assert.equal(elsewhere.state().saved, null);
  });

  it("keeps the saved rows when a load fails, and counts the failure", async () => {
    const shelf = memoryShelf({ savedAt: 1, rows: [row()], pendingRead: [] });
    const feed = notificationFeed({
      api: fakeApi({ list: () => ({ kind: "unreachable" }) }).api,
      siteId: "s1",
      shelf,
    });
    await feed.refresh();
    assert.equal(feed.state().failed, true);
    assert.equal(feed.state().failures, 1);
    assert.equal(feed.state().saved?.rows.length, 1);
    await feed.refresh();
    assert.equal(feed.state().failures, 2);
  });

  it("marks a row read at once and tells Hum", async () => {
    const shelf = memoryShelf({
      savedAt: 1,
      rows: [row(), row({ id: "n2" })],
      pendingRead: [],
    });
    const { api, reads } = fakeApi({ list: () => ({ kind: "unreachable" }) });
    const feed = notificationFeed({ api, siteId: "s1", shelf });
    feed.markRead(["n1"]);
    assert.deepEqual(
      feed.state().saved?.rows.map((r) => r.unread),
      [false, true],
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(reads, [["n1"]]);
    assert.deepEqual(feed.state().saved?.pendingRead, []);
  });

  it("keeps a read mark made offline and sends it before the next load", async () => {
    const shelf = memoryShelf({ savedAt: 1, rows: [row()], pendingRead: [] });
    let online = false;
    let told = false;
    const { api, reads } = fakeApi({
      list: () => ({
        kind: "ok",
        // Hum says read only once it has heard.
        value: { notifications: [row({ unread: !told })], next: null },
      }),
      markRead: (ids) => {
        if (!online) return { kind: "unreachable" };
        told = true;
        return { kind: "ok", value: ids.length };
      },
    });
    const feed = notificationFeed({ api, siteId: "s1", shelf });
    feed.markRead(["n1"]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(parseSaved(shelf.text, "s1")?.pendingRead, ["n1"]);
    online = true;
    await feed.refresh();
    assert.deepEqual(reads, [["n1"], ["n1"]]);
    assert.deepEqual(feed.state().saved?.pendingRead, []);
    assert.equal(feed.state().saved?.rows[0]?.unread, false);
  });

  it("keeps an offline read mark after returning to a site with a load in flight", async () => {
    const shelf = memoryShelf({ savedAt: 1, rows: [row()], pendingRead: [] });
    let finishList!: (
      value: Awaited<ReturnType<NotificationsApi["list"]>>,
    ) => void;
    const oldList = new Promise<Awaited<ReturnType<NotificationsApi["list"]>>>(
      (resolve) => {
        finishList = resolve;
      },
    );
    const { api } = fakeApi({
      list: () => ({ kind: "unreachable" }),
      markRead: () => ({ kind: "unreachable" }),
    });
    const oldFeed = notificationFeed({
      api: { ...api, list: () => oldList },
      siteId: "s1",
      shelf,
    });
    const refreshing = oldFeed.refresh();
    await Promise.resolve();
    oldFeed.setActive(false);

    const reopened = notificationFeed({ api, siteId: "s1", shelf });
    reopened.setActive(true);
    reopened.markRead(["n1"]);
    finishList({ kind: "ok", value: { notifications: [row()], next: null } });
    await refreshing;

    const relaunched = notificationFeed({ api, siteId: "s1", shelf });
    assert.deepEqual(relaunched.state().saved?.pendingRead, ["n1"]);
    assert.equal(relaunched.state().saved?.rows[0]?.unread, false);
  });

  it("lays a mark Hum hasn't taken yet over a fresh list", async () => {
    const shelf = memoryShelf({
      savedAt: 1,
      rows: [row()],
      pendingRead: ["n1"],
    });
    const { api } = fakeApi({
      list: () => ({
        kind: "ok",
        value: { notifications: [row()], next: null },
      }),
      markRead: () => ({ kind: "unreachable" }),
    });
    const feed = notificationFeed({ api, siteId: "s1", shelf });
    await feed.refresh();
    assert.equal(feed.state().saved?.rows[0]?.unread, false);
    assert.deepEqual(feed.state().saved?.pendingRead, ["n1"]);
  });

  it("marks only unread rows read", () => {
    const rows = [row({ id: "a" }), row({ id: "b", unread: false })];
    assert.deepEqual(
      withRead(rows, new Set(["a", "b"])).map((r) => r.unread),
      [false, false],
    );
    const { api, reads } = fakeApi({ list: () => ({ kind: "unreachable" }) });
    const feed = notificationFeed({
      api,
      siteId: "s1",
      shelf: memoryShelf({ savedAt: 1, rows, pendingRead: [] }),
    });
    feed.markRead(["b"]);
    assert.deepEqual(reads, []);
  });
});

describe("the notification API", () => {
  const server = "https://hum.example";
  it("reads the list with the token in the header and marks rows read", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return url.endsWith("/read")
        ? Response.json({ read: 1 })
        : Response.json({
            notifications: [
              row(),
              { ...row({ id: "x" }), kind: "from_the_future" },
            ],
            next: null,
          });
    };
    const api = notificationsApi(server, "tok-secret", { fetch });
    const list = await api.list("s1");
    assert.equal(list.kind, "ok");
    assert.deepEqual(
      list.kind === "ok" ? list.value.notifications.map((r) => r.id) : [],
      ["n1"],
    );
    assert.equal(
      calls[0]?.url,
      "https://hum.example/api/notifications?filter=all&site=s1",
    );
    assert.equal(
      (calls[0]?.init.headers as Record<string, string> | undefined)
        ?.authorization,
      "Bearer tok-secret",
    );
    assert.deepEqual(await api.markRead(["n1"]), { kind: "ok", value: 1 });
    assert.equal(calls[1]?.init.body, JSON.stringify({ ids: ["n1"] }));
  });

  it("hears a Requester's refusal", async () => {
    const api = notificationsApi(server, "t", {
      fetch: async () => Response.json({ error: "no_inbox" }, { status: 403 }),
    });
    assert.deepEqual(await api.list("s1"), {
      kind: "refused",
      error: { error: "no_inbox" },
    });
  });

  it("keeps the daily PM summary's count (#524)", () => {
    const page = parseNotificationPage({
      notifications: [
        {
          ...row({ kind: "pm_work_orders_summary", record_table: "site" }),
          what: {
            kind: "pm_work_orders_summary",
            key: "session.notifications.what.pmWorkOrdersCreated",
            params: { count: 2, extra: "dropped" },
          },
        },
      ],
      next: null,
    });
    assert.deepEqual(page.notifications[0]?.what.params, { count: 2 });
  });

  it("rejects a page that isn't one", () => {
    assert.throws(() => parseNotificationPage({ rows: [] }));
  });
});

describe("Requesters", () => {
  it("have no Inbox tab", () => {
    assert.equal(hasInbox(["Requester"]), false);
    assert.equal(
      reaches(tabLayout({ held: ["Requester"], guest: false }), "inbox"),
      false,
    );
    assert.equal(
      reaches(tabLayout({ held: ["Technician"], guest: false }), "inbox"),
      true,
    );
    assert.deepEqual(
      waitingRows({
        held: ["Requester"],
        inbox: emptyInbox(),
        requests: null,
        now: NOW,
      }),
      [],
    );
  });
});

it("opens a transfer projection live without waiting for a local sync row", () => {
  assert.deepEqual(
    recordTarget(
      { table: "part_transfer_site", id: "receiving-projection" },
      [],
      () => {
        assert.fail("transfer links should use the live site lookup");
      },
    ),
    {
      kind: "open",
      table: "part_transfer_site",
      id: "receiving-projection",
      code: null,
      name: "",
    },
  );
});

it("hides cached purchase alerts immediately when the current site loses purchase access", () => {
  const work = row();
  const order = row({ id: "po", record_table: "purchase_order" });
  const request = row({ id: "pr", record_table: "purchase_request" });
  const saved = {
    siteId: "s1",
    savedAt: NOW,
    rows: [work, order, request],
    pendingRead: ["po"],
  };
  assert.equal(visibleNotifications(saved, true), saved);
  assert.deepEqual(visibleNotifications(saved, false), {
    ...saved,
    rows: [work],
  });
  assert.deepEqual(saved.rows, [work, order, request]);
});

it("keeps the target comment on an order mention", () => {
  const page = parseNotificationPage({
    notifications: [
      row({
        record_table: "purchase_order",
        record_id: "po",
        comment_id: "authorised-comment",
      }),
    ],
    next: null,
  });
  const [notice] = page.notifications;
  assert.ok(notice);
  assert.deepEqual(
    rowTarget(notice, () => false),
    {
      kind: "open",
      table: "purchase_order",
      id: "po",
      code: notice.code,
      name: notice.title,
      commentId: "authorised-comment",
    },
  );
});
