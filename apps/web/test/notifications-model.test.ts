import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  makesNotification,
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationKind,
  notificationWhat,
  sampleSession,
  withRole,
} from "@hum/session";
import type {
  NotificationPage,
  NotificationView,
  WaitingCounts,
} from "../src/notifications-api.ts";
import {
  badgeText,
  failureOutcome,
  feedReducer,
  groupByDay,
  hasInbox,
  initialFeed,
  itemOpen,
  kindIcon,
  pendingAssetStep,
  recordTarget,
  rowText,
  unreadAfterRead,
  unreadCount,
  waitingRows,
  whatText,
  whenText,
  whoText,
  withReadMarks,
} from "../src/notifications-model.ts";

const TZ = "America/Chicago";
// 15:00 in Chicago on 8 December 2026.
const NOW = new Date("2026-12-08T21:00:00Z");

function row(over: Partial<NotificationView> = {}): NotificationView {
  return {
    id: "n1",
    site_id: "00000000-0000-4000-8000-000000000d02",
    kind: "work_assigned",
    record_table: "work_order",
    record_id: "wo-1",
    code: "WO-1051",
    title: "Boiler B-1 low water trip",
    what: { kind: "work_assigned", key: "assignedToYou", params: {} },
    actor: { name: "Priya Nair", role: "Planner" },
    at: "2026-12-08T15:41:00Z",
    first_at: "2026-12-08T15:41:00Z",
    unread: true,
    update_count: 1,
    items: [],
    ...over,
  };
}

function page(
  rows: NotificationView[],
  next: string | null = null,
): NotificationPage {
  return { notifications: rows, next };
}

describe("who has an inbox (Notifications rule 1)", () => {
  it("every signed-in person but a Requester", () => {
    assert.equal(hasInbox(sampleSession), true);
    assert.equal(hasInbox(withRole(sampleSession, "Technician")), true);
    assert.equal(hasInbox(withRole(sampleSession, "Viewer")), true);
  });

  it("someone holding only Requester roles has none", () => {
    const requester = {
      ...sampleSession,
      rolesAt: { D02: ["Requester" as const], T01: ["Requester" as const] },
    };
    assert.equal(hasInbox(requester), false);
    // A Requester here and a Technician elsewhere still has an inbox.
    assert.equal(hasInbox(withRole(sampleSession, "Requester")), true);
  });

  it("a Requester answered 403 no_inbox loses the item", () => {
    assert.equal(failureOutcome({ error: "no_inbox" }), "no_inbox");
  });
});

describe("the sidebar badge", () => {
  it("counts unread rows on the first Unread page", () => {
    const unread = unreadCount(
      page([row(), row({ id: "n2" }), row({ id: "n3", unread: false })]),
    );
    assert.deepEqual(unread, { count: 2, more: false });
    assert.equal(badgeText(unread), "2");
  });

  it("shows nothing at 0", () => {
    assert.equal(badgeText(unreadCount(page([]))), null);
    assert.equal(badgeText(unreadCount(null)), null);
  });

  it("says there are more than one page holds", () => {
    const rows = Array.from({ length: 50 }, (_, i) => row({ id: `n${i}` }));
    assert.equal(badgeText(unreadCount(page(rows, "cursor"))), "50+");
  });

  it("drops by what was marked read here, never below 0", () => {
    const rows = [row(), row({ id: "n2", unread: false })];
    assert.deepEqual(
      unreadAfterRead({ count: 3, more: false }, rows, ["n1", "n2"]),
      { count: 2, more: false },
    );
    assert.deepEqual(unreadAfterRead({ count: 0, more: false }, rows, ["n1"]), {
      count: 0,
      more: false,
    });
  });
});

describe("rows", () => {
  it("reads code, title, what happened and who · when", () => {
    const text = rowText(row(), NOW, TZ);
    assert.deepEqual(text, {
      icon: "person",
      code: "WO-1051",
      title: "Boiler B-1 low water trip",
      what: "Assigned to you",
      grouped: false,
      who: "Priya Nair, Planner",
      when: { text: "09:41", clock: true },
    });
  });

  it("names Hum as who on a due or overdue row (#748 ruling)", () => {
    const text = rowText(
      row({
        kind: "work_due",
        what: {
          kind: "work_due",
          key: "dueToday",
          params: { due: "overdue", more: 3 },
        },
        actor: null,
      }),
      NOW,
      TZ,
    );
    assert.equal(text.icon, "today");
    assert.equal(text.what, "Overdue");
    assert.equal(text.who, "Hum");
    assert.deepEqual(text.when, { text: "09:41", clock: true });
  });

  it("shows the daily PM summary as Hum's count of created orders (#524)", () => {
    const text = rowText(
      row({
        kind: "pm_work_orders_summary",
        record_table: "site",
        record_id: "00000000-0000-4000-8000-000000000d02",
        code: null,
        title: "PM work orders",
        what: {
          kind: "pm_work_orders_summary",
          key: "session.notifications.what.pmWorkOrdersCreated",
          params: { count: 3 },
        },
        actor: null,
      }),
      NOW,
      TZ,
    );
    assert.equal(text.icon, "pm-schedule");
    assert.equal(text.title, "PM work orders");
    assert.equal(text.what, "3 created today");
    assert.equal(text.who, "Hum");
  });

  it("groups updates to one record as N updates", () => {
    const text = rowText(row({ update_count: 3 }), NOW, TZ);
    assert.equal(text.grouped, true);
    assert.equal(text.what, "3 updates");
  });

  it("falls back to the code when the record has no title", () => {
    assert.equal(rowText(row({ title: null }), NOW, TZ).title, "WO-1051");
    assert.equal(rowText(row({ title: null, code: null }), NOW, TZ).title, "");
  });

  it("names who did it with their role, the name alone, or no one", () => {
    assert.equal(
      whoText({ name: "Luis Ortega", role: "Technician" }),
      "Luis Ortega, Technician",
    );
    assert.equal(whoText({ name: "Luis Ortega", role: null }), "Luis Ortega");
    assert.equal(
      whoText({ name: "Luis Ortega", role: "Wizard" }),
      "Luis Ortega",
    );
    assert.equal(whoText(null), null);
  });

  it("says when as the site clock today, Yesterday, or the day", () => {
    assert.deepEqual(whenText("2026-12-08T15:41:00Z", NOW, TZ), {
      text: "09:41",
      clock: true,
    });
    assert.deepEqual(whenText("2026-12-07T20:00:00Z", NOW, TZ), {
      text: "Yesterday",
      clock: false,
    });
    const older = whenText("2026-12-01T20:00:00Z", NOW, TZ);
    assert.equal(older.clock, false);
    assert.notEqual(older.text, "Yesterday");
    // 02:00 UTC on the 8th is still the 7th in Chicago.
    assert.equal(whenText("2026-12-08T02:00:00Z", NOW, TZ).text, "Yesterday");
  });

  it("says what happened for each variant", () => {
    assert.equal(
      whatText({ kind: "work_assigned", params: { crew: "Boiler crew" } }),
      "Assigned to Boiler crew",
    );
    assert.equal(
      whatText({ kind: "work_moved_back", params: { status: "planned" } }),
      notificationWhat("work_moved_back", { status: "planned" }),
    );
    assert.equal(
      whatText({ kind: "work_moved_back", params: {} }),
      "Moved back",
    );
    assert.equal(
      whatText({ kind: "work_rescheduled", params: {} }),
      "Taken off its day",
    );
    assert.match(
      whatText({
        kind: "work_rescheduled",
        params: { day: "2026-12-09", shift: "Night" },
      }),
      /^Moved to .+, Night$/,
    );
    assert.equal(
      whatText({ kind: "priority_one_created", params: {} }),
      notificationWhat("priority_one_created"),
    );
  });

  it("gives each kind its icon", () => {
    assert.equal(kindIcon("work_assigned"), "person");
    assert.equal(kindIcon("work_on_hold"), "hold");
    assert.equal(kindIcon("work_reopened"), "refresh");
    assert.equal(kindIcon("breakdown_on_the_spot"), "downtime");
    assert.equal(kindIcon("safety_on_the_spot"), "downtime");
    assert.equal(kindIcon("priority_one_created"), "alert");
    assert.equal(kindIcon("equipment_flagged"), "flag");
    assert.equal(kindIcon("work_moved_back"), "history");
    assert.equal(kindIcon("mentioned"), "at");
    assert.equal(kindIcon("work_commented"), "comment");
    assert.equal(kindIcon("work_due"), "today");
  });
});

describe("Today and Earlier", () => {
  it("groups by the site's day and leaves out empty groups", () => {
    const today = row({ id: "a", at: "2026-12-08T15:41:00Z" });
    const lateLastNight = row({ id: "b", at: "2026-12-08T03:00:00Z" });
    const groups = groupByDay([today, lateLastNight], NOW, TZ);
    assert.deepEqual(
      groups.map((g) => [g.key, g.label, g.rows.map((r) => r.id)]),
      [
        ["today", "Today", ["a"]],
        ["earlier", "Earlier", ["b"]],
      ],
    );
    assert.deepEqual(
      groupByDay([lateLastNight], NOW, TZ).map((g) => g.key),
      ["earlier"],
    );
    assert.deepEqual(groupByDay([], NOW, TZ), []);
  });
});

describe("Waiting for you", () => {
  const none: WaitingCounts = { requests: null, conflicts: null, review: null };

  it("shows no rows for a role with none (Technician, Viewer)", () => {
    assert.deepEqual(waitingRows(none, "Conflict Inbox", NOW), []);
    assert.deepEqual(waitingRows(null, "Conflict Inbox", NOW), []);
  });

  it("counts requests with the queue's age, or Nothing to review", () => {
    const [requests] = waitingRows(
      {
        ...none,
        requests: { count: 4, oldest_at: null, oldest_age_seconds: 7200 },
      },
      "Conflict Inbox",
      NOW,
    );
    assert.equal(requests?.label, "Requests");
    assert.match(requests?.sub ?? "", /^4 waiting · oldest /);
    assert.equal(requests?.tone, "neutral");
    const [empty] = waitingRows(
      {
        ...none,
        requests: { count: 0, oldest_at: null, oldest_age_seconds: null },
      },
      "Conflict Inbox",
      NOW,
    );
    assert.equal(empty?.sub, "Nothing to review");
    assert.equal(empty?.count, 0);
  });

  it("adds the review queue to the person's conflicts under the Conflict Inbox label", () => {
    const rows = waitingRows(
      {
        requests: null,
        conflicts: { count: 1, oldest_at: null, oldest_age_seconds: 60 },
        review: { count: 2, oldest_at: null, oldest_age_seconds: 60 },
      },
      "Conflict Inbox",
      NOW,
    );
    assert.deepEqual(
      rows.map((r) => [r.key, r.label, r.count, r.sub, r.tone]),
      [["conflicts", "Conflict Inbox", 3, "3 need review", "redline"]],
    );
  });
});

describe("opening the record", () => {
  it("opens work orders, documents, assets, flags and requests", () => {
    assert.deepEqual(recordTarget(row()), { kind: "work_order", id: "wo-1" });
    assert.deepEqual(
      recordTarget(row({ record_table: "document", record_id: "d1" })),
      { kind: "document", id: "d1" },
    );
    assert.deepEqual(
      recordTarget(
        row({
          record_table: "equipment_flag",
          record_id: "f1",
          kind: "equipment_flagged",
        }),
      ),
      { kind: "equipment_flag", id: "f1", list: "handle" },
    );
    assert.deepEqual(
      recordTarget(
        row({
          record_table: "equipment_flag",
          record_id: "f1",
          kind: "flag_handled",
        }),
      ),
      { kind: "equipment_flag", id: "f1", list: "yours" },
    );
    assert.deepEqual(
      recordTarget(
        row({ record_table: "asset", record_id: "a1", kind: "mentioned" }),
      ),
      { kind: "asset", id: "a1" },
    );
    assert.deepEqual(
      recordTarget(
        row({ record_table: "request", record_id: "r1", kind: "mentioned" }),
      ),
      { kind: "request", id: "r1" },
    );
    assert.deepEqual(
      recordTarget(
        row({
          record_table: "request",
          record_id: "r1",
          kind: "mentioned",
          comment_id: "c0ffee00-0000-4000-8000-000000000001",
        }),
      ),
      {
        kind: "request",
        id: "r1",
        commentId: "c0ffee00-0000-4000-8000-000000000001",
      },
    );
  });

  it("a grouped row's mention opens on its own comment, not the group's newest", () => {
    const older = "c0ffee00-0000-4000-8000-000000000001";
    const newer = "c0ffee00-0000-4000-8000-000000000002";
    const mention = (comment_id: string | null, at: string) => ({
      what: { kind: "mentioned" as const, key: "mentionedYou", params: {} },
      actor: { name: "Priya Nair", role: "Planner" },
      at,
      comment_id,
    });
    const grouped = row({
      record_table: "request",
      record_id: "r1",
      kind: "mentioned",
      update_count: 3,
      comment_id: newer,
      items: [
        mention(newer, "2026-12-08T15:42:00Z"),
        mention(older, "2026-12-08T15:41:00Z"),
        mention(null, "2026-12-08T15:40:00Z"),
      ],
    });
    const [first, second, other] = grouped.items;
    assert.ok(first && second && other);
    const opened = itemOpen(grouped, second);
    assert.ok(opened);
    assert.deepEqual(recordTarget(opened), {
      kind: "request",
      id: "r1",
      commentId: older,
    });
    assert.equal(opened.id, grouped.id);
    assert.equal(itemOpen(grouped, other), null);
    assert.equal(
      recordTarget(itemOpen(grouped, first) ?? grouped).kind,
      "request",
    );
  });

  it("sends conflicts to the inbox and records without a screen to the list", () => {
    assert.deepEqual(recordTarget(row({ record_table: "sync_conflict" })), {
      kind: "conflicts",
    });
    for (const table of ["pm", "meter_reading", "site", "not_a_table"]) {
      assert.deepEqual(recordTarget(row({ record_table: table })), {
        kind: "notifications",
      });
    }
  });

  it("keeps purchase approvals distinct from work requests and sends plan changes to the job", () => {
    assert.deepEqual(
      recordTarget(
        row({
          id: "approval-1",
          kind: "purchase_request_needs_approval",
          record_table: "purchase_request",
          record_id: "purchase-1",
        }),
      ),
      {
        kind: "purchase_request",
        id: "purchase-1",
        notificationId: "approval-1",
      },
    );
    assert.deepEqual(
      recordTarget(
        row({ kind: "purchase_plan_changed", record_table: "work_order" }),
      ),
      { kind: "work_order", id: "wo-1" },
    );
  });

  it("preserves an allocated approval's exact order and site", () => {
    const approval = row({
      record_table: "purchase_request",
      record_id: "request-1",
      allocated_order_id: "order-2",
    });
    assert.deepEqual(recordTarget(approval), {
      kind: "purchase_request",
      id: "request-1",
      notificationId: approval.id,
      allocatedId: "order-2",
      siteId: approval.site_id,
    });
  });

  it("routes dispatch and receipt to their site's transfer projection", () => {
    for (const [kind, siteId] of [
      ["part_transfer_dispatched", "destination-site"],
      ["part_transfer_received", "source-site"],
    ] as const) {
      const transfer = row({
        kind,
        record_table: "part_transfer_site",
        record_id: "projection-id",
        site_id: siteId,
      });
      assert.deepEqual(recordTarget(transfer), {
        kind: "part_transfer_site",
        id: "projection-id",
        siteId,
      });
      assert.deepEqual(recordTarget({ ...transfer, site_id: null }), {
        kind: "notifications",
      });
    }
  });

  it("gives every kind that makes a notification a target", () => {
    for (const kind of Object.keys(NOTIFICATION_EVENTS) as NotificationKind[]) {
      if (!makesNotification(kind)) continue;
      const event: NotificationEvent = NOTIFICATION_EVENTS[kind];
      const tables =
        typeof event.record === "string" ? [event.record] : event.record;
      for (const table of tables) {
        // The daily PM summary opens nothing new: it lands on the list (#524).
        if (kind === "pm_work_orders_summary") continue;
        const target = recordTarget(
          row({ kind, record_table: table, record_id: "x1" }),
        );
        assert.notEqual(target.kind, "notifications", `${kind} on ${table}`);
      }
    }
  });
});

describe("the feed", () => {
  it("loads, then pages with Hum's cursor", () => {
    let feed = feedReducer(initialFeed(), {
      type: "loaded",
      page: page([row({ id: "a" }), row({ id: "b" })], "cursor-1"),
    });
    assert.equal(feed.load, "loaded");
    assert.equal(feed.next, "cursor-1");
    feed = feedReducer(feed, { type: "more" });
    assert.equal(feed.more, "loading");
    // A second ask while one is out does nothing.
    assert.equal(feedReducer(feed, { type: "more" }), feed);
    feed = feedReducer(feed, {
      type: "moreLoaded",
      page: page([row({ id: "b" }), row({ id: "c" })], null),
    });
    assert.deepEqual(
      feed.rows.map((r) => r.id),
      ["a", "b", "c"],
    );
    assert.equal(feed.next, null);
    assert.equal(feed.more, "idle");
    assert.equal(feedReducer(feed, { type: "more" }), feed);
  });

  it("keeps older pages when a refresh lands", () => {
    let feed = feedReducer(initialFeed(), {
      type: "loaded",
      page: page([row({ id: "a", at: "2026-12-08T15:00:00Z" })], "c1"),
    });
    feed = feedReducer(feed, {
      type: "moreLoaded",
      page: page([row({ id: "old", at: "2026-12-01T15:00:00Z" })], "c2"),
    });
    feed = feedReducer(feed, {
      type: "loaded",
      page: page(
        [
          row({ id: "new", at: "2026-12-08T16:00:00Z" }),
          row({ id: "a", at: "2026-12-08T15:00:00Z" }),
        ],
        "c1b",
      ),
    });
    assert.deepEqual(
      feed.rows.map((r) => r.id),
      ["new", "a", "old"],
    );
    assert.equal(feed.next, "c2");
  });

  it("a refresh drops an order's older due row once a newer one for it comes in (#748)", () => {
    const due = (id: string, record: string, at: string) =>
      row({
        id,
        kind: "work_due",
        record_id: record,
        at,
        actor: null,
        what: { kind: "work_due", key: "dueToday", params: { due: "today" } },
      });
    let feed = feedReducer(initialFeed(), {
      type: "loaded",
      page: page([row({ id: "a", at: "2026-12-08T15:00:00Z" })], "c1"),
    });
    feed = feedReducer(feed, {
      type: "moreLoaded",
      page: page(
        [
          due("mon-1", "wo-1", "2026-12-07T05:00:00Z"),
          due("mon-2", "wo-2", "2026-12-07T05:00:00Z"),
        ],
        "c2",
      ),
    });
    feed = feedReducer(feed, {
      type: "loaded",
      page: page(
        [
          due("tue-1", "wo-1", "2026-12-08T16:00:00Z"),
          row({ id: "a", at: "2026-12-08T15:00:00Z" }),
        ],
        "c1b",
      ),
    });
    assert.deepEqual(
      feed.rows.map((r) => r.id),
      ["tue-1", "a", "mon-2"],
    );
  });

  it("a site switch drops the other site's rows and keeps the filter", () => {
    let feed = feedReducer(initialFeed("unread"), {
      type: "loaded",
      page: page([row({ id: "a" })], "c1"),
    });
    feed = feedReducer(feed, { type: "site" });
    assert.deepEqual(feed, initialFeed("unread"));
  });

  it("fails only the first load, and Try again asks again", () => {
    const failed = feedReducer(initialFeed(), { type: "failed" });
    assert.equal(failed.load, "failed");
    assert.equal(feedReducer(failed, { type: "retry" }).load, "loading");
    const loaded = feedReducer(initialFeed(), {
      type: "loaded",
      page: page([row()]),
    });
    assert.equal(feedReducer(loaded, { type: "failed" }), loaded);
  });

  it("an older page that fails offers Try again and keeps the rows", () => {
    let feed = feedReducer(initialFeed(), {
      type: "loaded",
      page: page([row()], "c"),
    });
    feed = feedReducer(feedReducer(feed, { type: "more" }), {
      type: "moreFailed",
    });
    assert.equal(feed.more, "failed");
    assert.equal(feed.rows.length, 1);
    assert.equal(feedReducer(feed, { type: "more" }).more, "loading");
  });

  it("a new filter starts over", () => {
    const loaded = feedReducer(initialFeed(), {
      type: "loaded",
      page: page([row()]),
    });
    const mentions = feedReducer(loaded, {
      type: "filter",
      filter: "mentions",
    });
    assert.deepEqual(mentions, initialFeed("mentions"));
    assert.equal(
      feedReducer(mentions, { type: "filter", filter: "mentions" }),
      mentions,
    );
  });

  it("marks one row read, or all of them", () => {
    const loaded = feedReducer(initialFeed(), {
      type: "loaded",
      page: page([row({ id: "a" }), row({ id: "b" })]),
    });
    const one = feedReducer(loaded, { type: "read", ids: ["a"] });
    assert.deepEqual(
      one.rows.map((r) => r.unread),
      [false, true],
    );
    const all = feedReducer(one, { type: "readAll" });
    assert.deepEqual(
      all.rows.map((r) => r.unread),
      [false, false],
    );
  });

  it("keeps read marks made here while an older answer lands", () => {
    const shown = [row({ id: "a", unread: false })];
    const answered = withReadMarks(
      page([row({ id: "a" }), row({ id: "b" })]),
      shown,
    );
    assert.deepEqual(
      answered.notifications.map((r) => r.unread),
      [false, true],
    );
  });
});

describe("answers that aren't a page", () => {
  it("signs out, hides the inbox, or shows the load error", () => {
    assert.equal(failureOutcome({ error: "signed_out" }), "signed_out");
    assert.equal(failureOutcome({ error: "session_ended" }), "signed_out");
    assert.equal(failureOutcome({ error: "no_inbox" }), "no_inbox");
    assert.equal(failureOutcome({ error: "no_connection" }), "failed");
    assert.equal(
      failureOutcome({ error: "server_error", status: 500 }),
      "failed",
    );
    assert.equal(failureOutcome({ error: "bad_request" }), "failed");
  });
});

describe("opening an asset after a site switch", () => {
  const pending = { siteId: "site-a", id: "pump-1" };
  const pump = { id: "pump-1", site_id: "site-a" };
  const at = (now: Partial<Parameters<typeof pendingAssetStep>[1]>) =>
    pendingAssetStep(pending, {
      siteId: "site-a",
      onAssets: true,
      list: "loaded",
      locationsReady: true,
      row: pump,
      ...now,
    });

  it("waits for the site's asset list and locations, then opens", () => {
    assert.deepEqual(at({ list: "loading", row: undefined }), { kind: "wait" });
    assert.deepEqual(at({ locationsReady: false }), { kind: "wait" });
    assert.deepEqual(at({}), { kind: "open", row: pump });
  });

  it("gives up when the person moves on or the asset isn't there", () => {
    assert.deepEqual(at({ siteId: "site-b" }), { kind: "drop" });
    assert.deepEqual(at({ onAssets: false }), { kind: "drop" });
    assert.deepEqual(at({ row: undefined }), { kind: "drop" });
    assert.deepEqual(at({ list: "failed", row: undefined }), { kind: "drop" });
    assert.deepEqual(at({ row: { ...pump, site_id: "site-b" } }), {
      kind: "drop",
    });
  });
});
