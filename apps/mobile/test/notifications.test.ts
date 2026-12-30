import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countUnread,
  type NotificationView,
  notificationWhat,
  parseNotificationPage,
} from "@hum/session";
import { notificationCopy as copy } from "../src/inbox/copy.ts";
import {
  hasInbox,
  type Inbox,
  type InboxItem,
  type LateItem,
} from "../src/inbox/model.ts";
import {
  ageText,
  feedNotice,
  feedSections,
  inboxBadge,
  kindIcon,
  recordTarget,
  rowTarget,
  rowText,
  showEmpty,
  showSkeleton,
  updatesHeading,
  visibleNotifications,
  waitingRows,
} from "../src/inbox/notifications.ts";
import { notificationsTransport } from "../src/inbox/notifications-api.ts";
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
    comment_id: null,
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

  it("names a program's kind with its name where a person's would be (#1473)", () => {
    const what = { kind: "mentioned" as const, key: "mentioned", params: {} };
    const actor = {
      name: "Integration Line Watch",
      role: "Technician",
      program: { name: "Line Watch", kind: "integration" as const },
    };
    const mention = row({ kind: "mentioned", what, actor });
    const single = rowText(mention, new Date(NOW), UTC);
    assert.deepEqual(
      [single.what, single.who],
      ["Mentioned you", "Integration Line Watch, Technician"],
    );
    const item = { what, actor, at: mention.at, comment_id: null };
    const grouped = rowText(
      { ...mention, update_count: 2, items: [item, item] },
      new Date(NOW),
      UTC,
    );
    assert.equal(grouped.who, "Integration Line Watch");
  });

  it("tells a program's mention and comment, a person's comment and a switched-off webhook apart in one inbox", () => {
    const program = { name: "Line Watch", kind: "integration" as const };
    const line = {
      name: "Integration Line Watch",
      role: "Technician",
      program,
    };
    const tess = { name: "Tess Sample", role: "Technician" };
    const inbox = (
      [
        ["mentioned", line, "09:41"],
        ["work_commented", line, "09:42"],
        ["work_commented", tess, "09:43"],
        ["webhook_switched_off", null, "09:44"],
      ] as const
    ).map(([kind, actor, clock]) =>
      row({
        kind,
        what: { kind, key: kind, params: {} },
        actor,
        at: `2026-12-08T${clock}:00Z`,
        ...(kind === "webhook_switched_off" && {
          record_table: "webhook",
          code: null,
          title: "Line board",
        }),
      }),
    );
    const shown = inbox.map((one) => {
      const text = rowText(one, new Date(NOW), UTC);
      return [text.icon, text.what, text.who, text.when];
    });
    assert.deepEqual(shown, [
      ["at", "Mentioned you", "Integration Line Watch, Technician", "09:41"],
      ["comment", "Commented", "Integration Line Watch, Technician", "09:42"],
      ["comment", "Commented", "Tess Sample, Technician", "09:43"],
      [
        "alert",
        "Webhook switched off after 3 days of failed deliveries",
        "Hum",
        "09:44",
      ],
    ]);
  });

  it("names each kind's icon", () => {
    assert.equal(kindIcon("work_on_hold"), "hold");
    assert.equal(
      notificationWhat("work_moved_back", { status: "approved" }),
      "Moved back to To plan",
    );
    assert.equal(kindIcon("work_moved_back", "approved"), "status-to-plan");
    assert.equal(kindIcon("work_moved_back", "planned"), "status-planned");
    assert.equal(kindIcon("work_moved_back"), "history");
    assert.equal(kindIcon("breakdown_on_the_spot"), "downtime");
    assert.equal(kindIcon("priority_one_created"), "alert");
    assert.equal(kindIcon("equipment_flagged"), "status-requested");
    assert.equal(kindIcon("mentioned"), "at");
    assert.equal(kindIcon("work_commented"), "comment");
    assert.equal(kindIcon("work_due"), "today");
  });

  it("reads the upgrade's approvals as Hum's, and opens no wrong record (#1481)", () => {
    const summary = row({
      kind: "approval_upgrade_summary",
      record_table: "site",
      record_id: "00000000-0000-4000-8000-000000000d02",
      code: null,
      title: "Approvals",
      what: {
        kind: "approval_upgrade_summary",
        key: "session.notifications.what.approvalUpgradeSummary",
        params: { count: 3 },
      },
      actor: null,
    });
    const text = rowText(summary, new Date(NOW), UTC);
    assert.equal(text.title, "Approvals");
    assert.equal(text.icon, "approval");
    assert.equal(
      text.what,
      "3 work orders from before the upgrade wait for your approval.",
    );
    assert.equal(text.who, "Hum");
    assert.deepEqual(
      rowTarget(summary, () => true),
      { kind: "none" },
    );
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

  it("shows that a webhook was switched off, and opens nothing: phones have no webhooks page", () => {
    const kind = "webhook_switched_off" as const;
    const off = row({
      kind,
      what: { kind, key: "webhookSwitchedOff", params: {} },
      record_table: "webhook",
      code: null,
      title: "Line board",
      actor: null,
    });
    const text = rowText(off, new Date(NOW), UTC);
    assert.deepEqual(
      [text.icon, text.title, text.what, text.who],
      [
        "alert",
        "Line board",
        "Webhook switched off after 3 days of failed deliveries",
        "Hum",
      ],
    );
    assert.deepEqual(
      rowTarget(off, () => true),
      { kind: "none" },
    );
  });

  it("says what an automation rule's notice is about and opens its record (#1494)", () => {
    const notice = row({
      kind: "automation_rule_notice",
      record_table: "location",
      record_id: "l1",
      code: "LOC-0001",
      title: "Line 3",
      what: {
        kind: "automation_rule_notice",
        key: "session.notifications.what.byAutomationRule",
        params: { rule: "Line 3 changes", started_by: "location_changed" },
      },
      actor: null,
    });
    const text = rowText(notice, new Date(NOW), UTC);
    assert.equal(text.icon, "source-automation");
    assert.equal(text.what, "Location changed · rule “Line 3 changes”");
    assert.equal(text.who, "Hum");
    for (const record_table of ["location", "pm"])
      assert.equal(
        rowTarget({ ...notice, record_table }, () => true).kind,
        "open",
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
          comment_id: null,
        },
        {
          what: { kind: "work_on_hold", key: "onHold", params: {} },
          actor: { name: "Luis Ortega", role: null },
          at: "2026-12-08T09:40:00Z",
          comment_id: null,
        },
        {
          what: row().what,
          actor: { name: "Priya Nair", role: "Planner" },
          at: "2026-12-08T09:39:30Z",
          comment_id: null,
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

describe("the notification routes", () => {
  const server = "https://hum.example";
  it("lists with the token in the header and marks rows read", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return url.endsWith("/read")
        ? Response.json({ read: 1 })
        : Response.json({ notifications: [], next: null });
    };
    const transport = notificationsTransport(server, "tok-secret", { fetch });
    assert.deepEqual(await transport.list("s1", "all", null), {
      kind: "ok",
      body: { notifications: [], next: null },
    });
    await transport.list("s1", "all", "cursor");
    assert.equal(
      calls[0]?.url,
      "https://hum.example/api/notifications?filter=all&site=s1",
    );
    assert.equal(
      calls[1]?.url,
      "https://hum.example/api/notifications?filter=all&site=s1&before=cursor",
    );
    assert.equal(
      (calls[0]?.init.headers as Record<string, string> | undefined)
        ?.authorization,
      "Bearer tok-secret",
    );
    assert.deepEqual(await transport.markRead("s1", ["n1"]), {
      kind: "ok",
      body: { read: 1 },
    });
    assert.equal(calls[2]?.init.body, JSON.stringify({ ids: ["n1"] }));
    await transport.markRead("s1", "all");
    assert.equal(
      calls[3]?.init.body,
      JSON.stringify({ all: true, site: "s1" }),
    );
  });

  it("hears a Requester's refusal, and calls anything else no answer", async () => {
    const answering = (status: number, body: unknown) =>
      notificationsTransport(server, "t", {
        fetch: async () => Response.json(body, { status }),
      });
    assert.deepEqual(
      await answering(403, { error: "no_inbox" }).list("s1", "all", null),
      { kind: "refused", body: { error: "no_inbox" } },
    );
    assert.deepEqual(
      await answering(401, { error: "session_ended" }).markRead("s1", ["n1"]),
      { kind: "unreachable" },
    );
    assert.deepEqual(await answering(500, {}).list("s1", "all", null), {
      kind: "unreachable",
    });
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
  const suggested = row({ id: "run", record_table: "automation_rule_run" });
  const saved = {
    siteId: "s1",
    savedAt: NOW,
    rows: [work, order, request, suggested],
    pendingRead: ["po"],
  };
  assert.equal(visibleNotifications(saved, true, true, false, false), saved);
  assert.deepEqual(visibleNotifications(saved, false, false, true, false), {
    ...saved,
    rows: [work],
  });
  // A Storekeeper who is now only a Manager: the badge counts what is left.
  const manager =
    visibleNotifications(saved, true, false, true, false)?.rows ?? [];
  assert.deepEqual(manager, [work, order, request]);
  assert.equal(countUnread(saved.rows) - countUnread(manager), 1);
  assert.deepEqual(saved.rows, [work, order, request, suggested]);
});

it("hides a cached webhook notice from whoever can't set webhooks up, and nothing else (#1499)", () => {
  const kind = "webhook_switched_off" as const;
  const work = row();
  const order = row({ id: "po", record_table: "purchase_order" });
  const off = row({
    id: "off",
    kind,
    what: { kind, key: "webhookSwitchedOff", params: {} },
    record_table: "webhook",
  });
  const saved = {
    siteId: "s1",
    savedAt: NOW,
    rows: [off, work, order],
    pendingRead: ["off"],
  };
  for (const [purchases, webhooks, rows] of [
    [true, true, [off, work, order]],
    [true, false, [work, order]],
    [false, true, [off, work]],
    [false, false, [work]],
  ] as const)
    assert.deepEqual(
      visibleNotifications(saved, purchases, true, webhooks, false),
      {
        ...saved,
        rows,
      },
    );
  assert.equal(visibleNotifications(null, false, false, false, false), null);
  assert.deepEqual(saved.rows, [off, work, order]);
});

it("keeps the target comment on an order mention, and drops one that isn't a comment id", () => {
  const comment = "c0ffee00-0000-4000-8000-00000000000a";
  const page = parseNotificationPage({
    notifications: [
      row({
        record_table: "purchase_order",
        record_id: "po",
        comment_id: comment.toUpperCase(),
      }),
      row({
        id: "n2",
        record_table: "purchase_order",
        record_id: "po",
        comment_id: "authorised-comment",
      }),
    ],
    next: null,
  });
  const [notice, unknown] = page.notifications;
  assert.ok(notice && unknown);
  assert.equal(unknown.comment_id, null);
  assert.equal(rowTarget(unknown, () => false).kind, "open");
  assert.ok(!("commentId" in rowTarget(unknown, () => false)));
  assert.deepEqual(
    rowTarget(notice, () => false),
    {
      kind: "open",
      table: "purchase_order",
      id: "po",
      code: notice.code,
      name: notice.title,
      commentId: comment,
    },
  );
});

it("hides a cached pause from whoever can't build rules, and nothing else (#1760)", () => {
  const kind = "automation_rule_paused" as const;
  const work = row();
  const pause = row({
    id: "pause",
    kind,
    what: { kind, key: "automationRulePaused", params: {} },
    record_table: "automation_rule",
    record_id: "rule-1",
  });
  // A rule's notice is about the work order it ran on.
  const told = row({ id: "told", kind: "automation_rule_notice" });
  const saved = {
    siteId: "s1",
    savedAt: NOW,
    rows: [pause, work, told],
    pendingRead: ["pause"],
  };
  assert.equal(visibleNotifications(saved, true, true, true, true), saved);
  assert.deepEqual(visibleNotifications(saved, true, true, true, false), {
    ...saved,
    rows: [work, told],
  });
});
