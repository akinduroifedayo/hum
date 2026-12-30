import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createNotificationInbox,
  type InboxAnswer,
  type InboxShelf,
  type InboxTransport,
  NOTIFICATION_READ_BATCH,
  type NotificationFilter,
  type NotificationKind,
  notificationWhat,
  parseNotification,
  parseNotificationPage,
  parseSavedNotifications,
  parseUpgradeOrdersPage,
  parseWaitingCounts,
  type SavedNotifications,
  savedNotificationsText,
  upgradeOrdersPath,
} from "../src/index.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const OTHER = "00000000-0000-4000-8000-000000000d03";
const COMMENT = "c0ffee00-0000-4000-8000-00000000000a";
const NOW = Date.parse("2026-12-08T12:00:00Z");

it("asks for one site and reads only work order links from a summary page", () => {
  const order = { id: COMMENT, code: "WO-1234", title: "Repair pump" };
  const page = { count: 1, orders: [order], next: null };
  assert.equal(
    upgradeOrdersPath(OTHER, SITE, COMMENT),
    `/api/notifications/${OTHER}/work-orders?site=${SITE}&after=${COMMENT}`,
  );
  assert.deepEqual(
    parseUpgradeOrdersPage({
      ...page,
      orders: [{ ...order, reason: "private" }],
    }),
    page,
  );
  for (const change of [
    { count: 0 },
    { orders: [{ ...order, id: "bad" }] },
    { next: OTHER },
    { orders: Array(26).fill(order), count: 26 },
  ])
    assert.throws(() => parseUpgradeOrdersPage({ ...page, ...change }));
});

/** A row as Hum sends it. */
function wire(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "n1",
    site_id: SITE,
    kind: "work_assigned",
    record_table: "work_order",
    record_id: "wo-1",
    code: "WO-1051",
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

const page = (rows: unknown[], next: string | null = null) => ({
  notifications: rows,
  next,
});

const ok = (body: unknown): InboxAnswer => ({ kind: "ok", body });
const unreachable: InboxAnswer = { kind: "unreachable" };

interface Asked {
  call: "list" | "waiting" | "markRead";
  site: string;
  filter?: NotificationFilter;
  before?: string | null;
  which?: readonly string[] | "all";
}

/** Hum in memory: each call is recorded and answered by `answer`, which may hold it open. */
function memoryTransport(
  answer: (asked: Asked) => InboxAnswer | Promise<InboxAnswer>,
  withWaiting = true,
) {
  const asked: Asked[] = [];
  const ask = async (a: Asked) => {
    asked.push(a);
    return answer(a);
  };
  const transport: InboxTransport = {
    list: (site, filter, before) => ask({ call: "list", site, filter, before }),
    markRead: (site, which) =>
      ask({
        call: "markRead",
        site,
        which: which === "all" ? "all" : [...which],
      }),
    ...(withWaiting && {
      waiting: (site: string) => ask({ call: "waiting", site }),
    }),
  };
  return { transport, asked };
}

/** A device's saved copies kept in memory, as the files would hold them. */
function memoryShelf(start: SavedNotifications[] = []) {
  const files = new Map<string, string>();
  for (const saved of start)
    files.set(saved.siteId, savedNotificationsText(saved));
  const shelf: InboxShelf = {
    read: (siteId) =>
      parseSavedNotifications(files.get(siteId) ?? null, siteId),
    write: (saved) => {
      files.set(saved.siteId, savedNotificationsText(saved));
    },
  };
  return { shelf, saved: (siteId = SITE) => shelf.read(siteId) };
}

function held(): {
  promise: Promise<InboxAnswer>;
  resolve: (a: InboxAnswer) => void;
} {
  let resolve!: (a: InboxAnswer) => void;
  const promise = new Promise<InboxAnswer>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function savedRows(
  rows: Record<string, unknown>[],
  pendingRead: string[] = [],
) {
  return {
    siteId: SITE,
    savedAt: 1,
    rows: rows.map(parseNotification),
    pendingRead,
  };
}

describe("reading Hum's answers", () => {
  it("reads a row, its updates and its mention's comment", () => {
    const row = parseNotification(
      wire({
        kind: "mentioned",
        what: { kind: "mentioned", key: "mentioned", params: {} },
        comment_id: COMMENT.toUpperCase(),
        update_count: 2,
        items: [
          {
            what: { kind: "mentioned", key: "mentioned", params: {} },
            actor: null,
            at: "2026-12-08T09:41:00Z",
            comment_id: COMMENT,
          },
          {
            what: { kind: "work_commented", key: "commented", params: {} },
            actor: null,
            at: "2026-12-08T09:40:00Z",
          },
        ],
      }),
    );
    assert.equal(row.comment_id, COMMENT);
    assert.deepEqual(
      row.items.map((i) => i.comment_id),
      [COMMENT, null],
    );
  });

  it("gives every row and update a comment id or null, never a bad one", () => {
    for (const comment_id of [undefined, null, "authorised-comment", 7]) {
      const row = parseNotification(
        wire({
          comment_id,
          items: [
            { what: wire().what, actor: null, at: wire().at, comment_id },
          ],
        }),
      );
      assert.equal(row.comment_id, null);
      assert.equal(row.items[0]?.comment_id, null);
    }
  });

  it("leaves out a row or update of a kind this build doesn't know yet", () => {
    const read = parseNotificationPage(
      page([
        wire(),
        wire({ id: "x", kind: "from_the_future" }),
        wire({
          id: "y",
          what: { kind: "from_the_future", key: "k", params: {} },
        }),
        wire({
          id: "z",
          update_count: 2,
          items: [
            {
              what: { kind: "from_the_future", key: "k" },
              actor: null,
              at: wire().at,
            },
            { what: wire().what, actor: null, at: wire().at },
          ],
        }),
      ]),
    );
    assert.deepEqual(
      read.notifications.map((r) => [r.id, r.items.length]),
      [
        ["n1", 0],
        ["z", 1],
      ],
    );
    assert.throws(() => parseNotification(wire({ kind: "from_the_future" })));
  });

  it("reads the notice that a webhook was switched off (#1490)", () => {
    const kind = "webhook_switched_off";
    const row = wire({
      kind,
      record_table: "webhook",
      code: null,
      title: "Line board",
      what: { kind, key: "webhookSwitchedOff", params: {} },
      actor: null,
    });
    assert.equal(parseNotification(row).what.kind, kind);
    assert.deepEqual(
      parseNotificationPage(page([row])).notifications.map((r) => r.kind),
      [kind],
    );
  });

  it("refuses what isn't a row or a page", () => {
    assert.throws(() => parseNotification(wire({ update_count: 0 })));
    assert.throws(() => parseNotification(wire({ unread: "yes" })));
    assert.throws(() => parseNotification(wire({ at: "soon" })));
    assert.throws(() => parseNotificationPage({ rows: [] }));
    assert.throws(() => parseNotificationPage(page([wire({ id: 1 })])));
  });

  it("keeps only the what params it knows (#524)", () => {
    const summary = parseNotification(
      wire({
        kind: "pm_work_orders_summary",
        record_table: "site",
        what: {
          kind: "pm_work_orders_summary",
          key: "session.notifications.what.pmWorkOrdersCreated",
          params: { count: 4, extra: "dropped", status: "sideways" },
        },
      }),
    );
    assert.deepEqual(summary.what.params, { count: 4 });
  });

  it("reads what started an automation rule, and its name (#1494)", () => {
    const notice = wire({
      id: "n2",
      kind: "automation_rule_notice",
      what: {
        kind: "automation_rule_notice",
        key: "session.notifications.what.byAutomationRule",
        params: { rule: "Breakdowns", started_by: "pm_changed", rule_id: "x" },
      },
    });
    const { params } = parseNotification(notice).what;
    assert.deepEqual(params, { rule: "Breakdowns", started_by: "pm_changed" });
    assert.equal(
      notificationWhat("automation_rule_notice", params),
      "PM changed · rule “Breakdowns”",
    );
    assert.equal(
      notificationWhat("automation_rule_notice", { ...params, rule: null }),
      "Automation rule",
    );
    // The one it tells isn't the approver, so it never says "your approval".
    const says = (started_by: NotificationKind) =>
      notificationWhat("automation_rule_notice", { ...params, started_by });
    assert.equal(
      says("approval_waiting"),
      "Waiting for approval · rule “Breakdowns”",
    );
    assert.equal(
      says("work_assigned"),
      "Assigned to someone or to a crew · rule “Breakdowns”",
    );
    assert.equal(
      says("work_rescheduled"),
      "Day or shift changed · rule “Breakdowns”",
    );
    assert.equal(says("work_due"), "Due today or overdue · rule “Breakdowns”");
    assert.equal(notificationWhat("work_assigned"), "Assigned to you");
    assert.equal(says("approval_approved"), "Approved · rule “Breakdowns”");
    assert.equal(
      says("meter_reading_confirmed"),
      "Meter reading confirmed · rule “Breakdowns”",
    );
  });

  it("reads why Hum paused an automation rule (#1504)", () => {
    const pause = (params: object) =>
      parseNotification(
        wire({
          id: "n3",
          kind: "automation_rule_paused",
          record_table: "automation_rule",
          what: {
            kind: "automation_rule_paused",
            key: "session.notifications.what.automationRulePaused",
            params,
          },
        }),
      ).what;
    const rule = "Hot bearing";
    const author = "Sample Planner";
    for (const [params, words] of [
      [
        { rule, author, reason: "too_many_runs" },
        "Hum paused “Hot bearing”. It ran more than 100 times in an hour.",
      ],
      [
        { rule, author, reason: "author_gone" },
        "Hum paused “Hot bearing”. Sample Planner can’t build rules here any more.",
      ],
      [{ rule, author }, "Automation rule paused by Hum"],
    ] as const) {
      const what = pause({ ...params, author_id: "x" });
      assert.deepEqual(what.params, params);
      assert.equal(notificationWhat(what.kind, what.params), words);
    }
    assert.deepEqual(pause({ rule, reason: "newer" }).params, { rule });
  });

  it("reads Waiting for you, null hiding a row", () => {
    assert.deepEqual(
      parseWaitingCounts({
        requests: {
          count: 4,
          oldest_at: "2026-12-08T13:00:00Z",
          oldest_age_seconds: 7200,
        },
        conflicts: null,
        review: { count: 1 },
      }),
      {
        requests: {
          count: 4,
          oldest_at: "2026-12-08T13:00:00Z",
          oldest_age_seconds: 7200,
        },
        conflicts: null,
        review: { count: 1, oldest_at: null, oldest_age_seconds: null },
        agent_proposals: null,
        approvals: null,
      },
    );
    assert.throws(() => parseWaitingCounts({ requests: { count: "4" } }));
  });
});

describe("the inbox without a shelf (web)", () => {
  it("asks for the open site's filter, the unread badge and Waiting for you", async () => {
    const { transport, asked } = memoryTransport((a) =>
      a.call === "waiting"
        ? ok({ requests: { count: 2 }, conflicts: null, review: null })
        : a.filter === "unread"
          ? ok(page([wire(), wire({ id: "n2" })], "cursor"))
          : ok(page([wire(), wire({ id: "n3", unread: false })], "c1")),
    );
    const inbox = createNotificationInbox({
      siteId: SITE,
      transport,
      now: () => NOW,
    });
    assert.equal(inbox.snapshot().load, "loading");
    await inbox.refresh();
    const view = inbox.snapshot();
    assert.equal(view.load, "loaded");
    assert.deepEqual(
      view.shown.map((r) => r.id),
      ["n1", "n3"],
    );
    assert.equal(view.next, "c1");
    assert.deepEqual(view.unread, { count: 2, more: true });
    assert.equal(view.waiting?.requests?.count, 2);
    assert.deepEqual(
      asked.map((a) => [a.call, a.site, a.filter]),
      [
        ["list", SITE, "all"],
        ["list", SITE, "unread"],
        ["waiting", SITE, undefined],
      ],
    );
  });

  it("asks only for the counts, or only the list", async () => {
    const { transport, asked } = memoryTransport(() => ok(page([])), false);
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh("counts");
    assert.deepEqual(
      asked.map((a) => a.filter),
      ["unread"],
    );
    assert.equal(inbox.snapshot().load, "loading");
    await inbox.refresh("feed");
    assert.deepEqual(
      asked.map((a) => a.filter),
      ["unread", "all"],
    );
  });

  it("asks Hum for each filter and starts the list over", async () => {
    const { transport, asked } = memoryTransport((a) =>
      ok(page(a.filter === "mentions" ? [] : [wire()])),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh("feed");
    inbox.setFilter("mentions");
    assert.equal(inbox.snapshot().load, "loading");
    assert.deepEqual(inbox.snapshot().rows, []);
    await inbox.refresh("feed");
    assert.deepEqual(
      asked.map((a) => a.filter),
      ["all", "mentions"],
    );
    assert.equal(inbox.snapshot().load, "loaded");
  });

  it("pages with Hum's cursor and keeps older pages when a refresh lands", async () => {
    let first = page([wire({ id: "a", at: "2026-12-08T15:00:00Z" })], "c1");
    const { transport, asked } = memoryTransport((a) =>
      a.before === "c1"
        ? ok(
            page(
              [
                wire({ id: "a" }),
                wire({ id: "old", at: "2026-12-01T15:00:00Z" }),
              ],
              "c2",
            ),
          )
        : ok(first),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh("feed");
    await inbox.loadMore();
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.id),
      ["a", "old"],
    );
    assert.equal(asked[1]?.before, "c1");
    first = page(
      [
        wire({ id: "new", at: "2026-12-08T16:00:00Z" }),
        wire({ id: "a", at: "2026-12-08T15:00:00Z" }),
      ],
      "c1b",
    );
    await inbox.refresh("feed");
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.id),
      ["new", "a", "old"],
    );
    assert.equal(inbox.snapshot().next, "c2");
  });

  it("keeps one due row per work order, the newest (#748)", async () => {
    const due = (id: string, record: string, at: string) =>
      wire({
        id,
        kind: "work_due",
        record_id: record,
        at,
        actor: null,
        what: { kind: "work_due", key: "dueToday", params: { due: "today" } },
      });
    let first = page([wire({ id: "a", at: "2026-12-08T15:00:00Z" })], "c1");
    const { transport } = memoryTransport((a) =>
      a.before === "c1"
        ? ok(
            page(
              [
                due("mon-1", "wo-1", "2026-12-07T05:00:00Z"),
                due("mon-2", "wo-2", "2026-12-07T05:00:00Z"),
              ],
              "c2",
            ),
          )
        : ok(first),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh("feed");
    await inbox.loadMore();
    first = page(
      [
        due("tue-1", "wo-1", "2026-12-08T16:00:00Z"),
        wire({ id: "a", at: "2026-12-08T15:00:00Z" }),
      ],
      "c1b",
    );
    await inbox.refresh("feed");
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.id),
      ["tue-1", "a", "mon-2"],
    );
  });

  it("fails only the first load; a failed refresh keeps the rows", async () => {
    let answer: InboxAnswer = unreachable;
    const { transport } = memoryTransport(() => answer, false);
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh("feed");
    assert.equal(inbox.snapshot().load, "failed");
    answer = ok(page([wire()], "c"));
    await inbox.refresh("feed");
    answer = { kind: "refused", body: { error: "bad_request" } };
    await inbox.refresh("feed");
    const view = inbox.snapshot();
    assert.equal(view.load, "loaded");
    assert.equal(view.failed, true);
    assert.equal(view.failures, 2);
    assert.equal(view.rows.length, 1);
    await inbox.loadMore();
    assert.equal(inbox.snapshot().more, "failed");
  });

  it("calls an unreadable answer a failure", async () => {
    const { transport } = memoryTransport(
      () => ok({ notifications: "nope" }),
      false,
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh();
    assert.equal(inbox.snapshot().load, "failed");
    assert.deepEqual(inbox.snapshot().unread, { count: 0, more: false });
  });

  it("asks a timer's refresh through the timer's reads", async () => {
    const answer = () => ok(page([wire()]));
    const person = memoryTransport(answer);
    const timer = memoryTransport(answer);
    const inbox = createNotificationInbox({
      siteId: SITE,
      transport: person.transport,
    });
    await inbox.refresh("counts", timer.transport);
    assert.deepEqual(
      timer.asked.map(({ call }) => call),
      ["list", "waiting"],
    );
    assert.deepEqual(person.asked, []);
    assert.equal(inbox.snapshot().unread.count, 1);
    await inbox.refresh("counts");
    assert.equal(timer.asked.length, 2);
    assert.equal(person.asked.length, 2);
  });

  it("hears a Requester's no_inbox and an ended session", async () => {
    let error = "no_inbox";
    const { transport } = memoryTransport(() => ({
      kind: "refused",
      body: { error },
    }));
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh();
    assert.equal(inbox.snapshot().access, "no_inbox");
    error = "session_ended";
    const ended = createNotificationInbox({ siteId: SITE, transport });
    await ended.refresh("counts");
    assert.equal(ended.snapshot().access, "signed_out");
  });

  it("marks a row read at once, tells Hum, then asks for the counts again", async () => {
    let unread = [wire({ id: "a" }), wire({ id: "b" })];
    const { transport, asked } = memoryTransport((a) => {
      if (a.call === "markRead") {
        unread = unread.filter(
          (r) => !(a.which as string[]).includes(r.id as string),
        );
        return ok({ read: 1 });
      }
      return ok(
        page(
          a.filter === "unread"
            ? unread
            : [wire({ id: "a" }), wire({ id: "b" })],
        ),
      );
    }, false);
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh();
    assert.equal(inbox.snapshot().unread.count, 2);
    const marking = inbox.markRead(["a"]);
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.unread),
      [false, true],
    );
    assert.equal(inbox.snapshot().unread.count, 1);
    await marking;
    assert.deepEqual(inbox.snapshot().pendingRead, []);
    assert.deepEqual(
      asked.slice(2).map((a) => [a.call, a.which ?? a.filter]),
      [
        ["markRead", ["a"]],
        ["list", "unread"],
      ],
    );
    assert.equal(inbox.snapshot().unread.count, 1);
  });

  it("undoes a read mark Hum refused or never heard", async () => {
    let mark: InboxAnswer = { kind: "refused", body: { error: "bad_request" } };
    const { transport } = memoryTransport((a) =>
      a.call === "markRead"
        ? mark
        : a.filter === "unread"
          ? unreachable
          : ok(page([wire({ id: "a" }), wire({ id: "b" })])),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh("feed");
    await inbox.markRead(["a"]);
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.unread),
      [true, true],
    );
    mark = unreachable;
    await inbox.markRead(["b"]);
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.unread),
      [true, true],
    );
    assert.deepEqual(inbox.snapshot().pendingRead, []);
  });

  it("marks all of the open site's read, and undoes it when Hum can't", async () => {
    let mark: InboxAnswer = unreachable;
    const { transport, asked } = memoryTransport(
      (a) =>
        a.call === "markRead"
          ? mark
          : a.filter === "unread"
            ? ok(page([wire({ id: "a" })], "more"))
            : ok(page([wire({ id: "a" }), wire({ id: "b", unread: false })])),
      false,
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.refresh();
    const marking = inbox.markRead("all");
    assert.deepEqual(inbox.snapshot().unread, { count: 0, more: false });
    await marking;
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.unread),
      [true, false],
    );
    mark = ok({ read: 1 });
    await inbox.markRead("all");
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.unread),
      [false, false],
    );
    assert.deepEqual(
      asked.filter((a) => a.call === "markRead").map((a) => [a.site, a.which]),
      [
        [SITE, "all"],
        [SITE, "all"],
      ],
    );
  });

  it("keeps a row read here while an answer asked before the mark lands", async () => {
    const list = held();
    const { transport } = memoryTransport(
      (a) =>
        a.call === "markRead"
          ? ok({ read: 1 })
          : a.filter === "unread"
            ? ok(page([]))
            : list.promise,
      false,
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    await inbox.markRead(["a"]);
    const refreshing = inbox.refresh("feed");
    await settle();
    await inbox.markRead(["b"]);
    list.resolve(
      ok(page([wire({ id: "a" }), wire({ id: "b" }), wire({ id: "c" })])),
    );
    await refreshing;
    // `a` was told to Hum before this list was asked: Hum's answer stands.
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => [r.id, r.unread]),
      [
        ["a", true],
        ["b", false],
        ["c", true],
      ],
    );
  });

  it("drops an answer for a site or filter it has left", async () => {
    const lists: ReturnType<typeof held>[] = [];
    const waits: ReturnType<typeof held>[] = [];
    const { transport } = memoryTransport((a) => {
      const h = held();
      (a.call === "waiting" ? waits : lists).push(h);
      return h.promise;
    });
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    const first = inbox.refresh();
    await settle();
    inbox.setFilter("unread");
    inbox.setSite(OTHER);
    for (const h of [...lists, ...waits])
      h.resolve(ok({ ...page([wire()], "x"), requests: { count: 9 } }));
    await first;
    const view = inbox.snapshot();
    assert.equal(view.siteId, OTHER);
    assert.equal(view.filter, "unread");
    assert.equal(view.load, "loading");
    assert.deepEqual(view.rows, []);
    assert.deepEqual(view.unread, { count: 0, more: false });
    assert.equal(view.waiting, null);
  });

  it("lets only the latest refresh land", async () => {
    const lists: ReturnType<typeof held>[] = [];
    const { transport } = memoryTransport(() => {
      const h = held();
      lists.push(h);
      return h.promise;
    }, false);
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    const older = inbox.refresh("feed");
    await settle();
    const newer = inbox.refresh("feed");
    await settle();
    lists[1]?.resolve(ok(page([wire({ id: "new" })])));
    await newer;
    lists[0]?.resolve(ok(page([wire({ id: "old" })])));
    await older;
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.id),
      ["new"],
    );
  });

  it("clears another site's rows and counts at once on a site switch", async () => {
    const { transport } = memoryTransport((a) =>
      a.call === "waiting" ? ok({ review: { count: 3 } }) : ok(page([wire()])),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    inbox.setFilter("unread");
    await inbox.refresh();
    let heard = 0;
    inbox.subscribe(() => {
      heard += 1;
    });
    inbox.setSite(OTHER);
    assert.equal(heard, 1);
    const view = inbox.snapshot();
    assert.deepEqual(
      [view.siteId, view.filter, view.load, view.rows.length, view.waiting],
      [OTHER, "unread", "loading", 0, null],
    );
  });

  it("takes Waiting for you as the device counts it, over an older ask", async () => {
    const wait = held();
    const { transport } = memoryTransport((a) =>
      a.call === "waiting" ? wait.promise : ok(page([])),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    const refreshing = inbox.refresh("counts");
    await settle();
    const counts = {
      requests: null,
      conflicts: { count: 1, oldest_at: null, oldest_age_seconds: null },
      review: null,
    };
    inbox.reconcileWaiting(counts);
    wait.resolve(ok({ requests: { count: 5 } }));
    await refreshing;
    assert.deepEqual(inbox.snapshot().waiting, counts);
    inbox.reconcileWaiting(null);
    assert.equal(inbox.snapshot().waiting, null);
  });

  it("goes quiet once disposed", async () => {
    const list = held();
    const { transport } = memoryTransport(() => list.promise, false);
    const inbox = createNotificationInbox({ siteId: SITE, transport });
    let heard = 0;
    inbox.subscribe(() => {
      heard += 1;
    });
    const refreshing = inbox.refresh("feed");
    const before = heard;
    inbox.dispose();
    list.resolve(ok(page([wire()])));
    await refreshing;
    assert.equal(heard, before);
    assert.deepEqual(inbox.snapshot().rows, []);
  });
});

describe("the inbox with a shelf (phone)", () => {
  it("lists all, filters here and counts unread from the rows", async () => {
    const { shelf } = memoryShelf();
    const { transport, asked } = memoryTransport(
      () =>
        ok(
          page([
            wire({ id: "a" }),
            wire({ id: "b", unread: false }),
            wire({ id: "d", site_id: null }),
            wire({
              id: "m",
              kind: "mentioned",
              unread: false,
              what: { kind: "mentioned", key: "k" },
            }),
            wire({
              id: "c",
              kind: "work_commented",
              unread: false,
              what: { kind: "work_commented", key: "k" },
            }),
          ]),
        ),
      false,
    );
    const inbox = createNotificationInbox({
      siteId: SITE,
      transport,
      shelf,
      now: () => NOW,
    });
    await inbox.refresh();
    assert.deepEqual(
      asked.map((a) => [a.call, a.filter]),
      [["list", "all"]],
    );
    assert.deepEqual(inbox.snapshot().unread, { count: 2, more: false });
    inbox.setFilter("unread");
    assert.deepEqual(
      inbox.snapshot().shown.map((r) => r.id),
      ["a", "d"],
    );
    inbox.setFilter("mentions");
    // A comment that mentions the reader, never one that only comments.
    assert.deepEqual(
      inbox.snapshot().shown.map((r) => r.id),
      ["m"],
    );
    assert.equal(inbox.snapshot().rows.length, 5);
    assert.equal(asked.length, 1, "a filter asks Hum nothing");
  });

  it("keeps Hum's answer on the shelf and shows it again offline", async () => {
    const { shelf, saved } = memoryShelf();
    const { transport } = memoryTransport(() => ok(page([wire()])), false);
    const inbox = createNotificationInbox({
      siteId: SITE,
      transport,
      shelf,
      now: () => NOW,
    });
    await inbox.refresh();
    assert.equal(saved()?.savedAt, NOW);
    assert.deepEqual(
      saved()?.rows.map((r) => r.id),
      ["n1"],
    );
    const offline = createNotificationInbox({
      siteId: SITE,
      transport: memoryTransport(() => unreachable).transport,
      shelf,
    });
    const view = offline.snapshot();
    assert.deepEqual(
      [view.load, view.savedAt, view.rows.map((r) => r.id)],
      ["loaded", NOW, ["n1"]],
    );
    await offline.refresh();
    assert.equal(offline.snapshot().failed, true);
    assert.equal(offline.snapshot().failures, 1);
    assert.equal(offline.snapshot().rows.length, 1);
  });

  it("never shows another site's saved list, and hydrates each site's own", () => {
    const { shelf } = memoryShelf([savedRows([wire()])]);
    const text = savedNotificationsText(savedRows([wire()]));
    assert.equal(parseSavedNotifications(text, OTHER), null);
    assert.equal(parseSavedNotifications("not json", SITE), null);
    assert.equal(
      parseSavedNotifications(
        JSON.stringify({ version: 1, savedAt: 1, rows: [], pendingRead: [] }),
        SITE,
      ),
      null,
    );
    const inbox = createNotificationInbox({
      siteId: OTHER,
      transport: memoryTransport(() => unreachable).transport,
      shelf,
    });
    assert.equal(inbox.snapshot().savedAt, null);
    inbox.setSite(SITE);
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.id),
      ["n1"],
    );
  });

  it("normalises a saved mention's comment id, as an answer's", () => {
    const text = JSON.stringify({
      version: 2,
      siteId: SITE,
      savedAt: 1,
      rows: [
        wire({ comment_id: "authorised-comment" }),
        wire({ id: "n2", comment_id: COMMENT.toUpperCase() }),
        wire({ id: "x", kind: "from_the_future" }),
        { broken: true },
      ],
      pendingRead: ["n1", 4],
    });
    const saved = parseSavedNotifications(text, SITE);
    assert.deepEqual(
      saved?.rows.map((r) => [r.id, r.comment_id]),
      [
        ["n1", null],
        ["n2", COMMENT],
      ],
    );
    assert.deepEqual(saved?.pendingRead, ["n1"]);
  });

  it("keeps a read mark made offline and sends it before the next list", async () => {
    const { shelf, saved } = memoryShelf([savedRows([wire()])]);
    let online = false;
    let told = false;
    const { transport, asked } = memoryTransport((a) => {
      if (a.call === "markRead") {
        if (!online) return unreachable;
        told = true;
        return ok({ read: 1 });
      }
      // Hum says read only once it has heard.
      return ok(page([wire({ unread: !told })]));
    }, false);
    const inbox = createNotificationInbox({ siteId: SITE, transport, shelf });
    await inbox.markRead(["n1"]);
    assert.equal(inbox.snapshot().rows[0]?.unread, false);
    assert.deepEqual(saved()?.pendingRead, ["n1"]);
    online = true;
    await inbox.refresh();
    assert.deepEqual(
      asked.map((a) => a.call),
      ["markRead", "markRead", "list"],
    );
    assert.deepEqual(saved()?.pendingRead, []);
    assert.equal(inbox.snapshot().rows[0]?.unread, false);
  });

  it("lays a mark Hum hasn't taken over a fresh list", async () => {
    const { shelf } = memoryShelf([savedRows([wire()], ["n1"])]);
    const { transport } = memoryTransport((a) =>
      a.call === "markRead" ? unreachable : ok(page([wire()])),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport, shelf });
    await inbox.refresh();
    assert.equal(inbox.snapshot().rows[0]?.unread, false);
    assert.deepEqual(inbox.snapshot().pendingRead, ["n1"]);
  });

  it("drops a mark Hum refused and shows the row unread again", async () => {
    const { shelf, saved } = memoryShelf([
      savedRows([wire(), wire({ id: "n2" })]),
    ]);
    const { transport } = memoryTransport(() => ({
      kind: "refused",
      body: { error: "bad_request" },
    }));
    const inbox = createNotificationInbox({ siteId: SITE, transport, shelf });
    await inbox.markRead(["n1"]);
    assert.deepEqual(
      inbox.snapshot().rows.map((r) => r.unread),
      [true, true],
    );
    assert.deepEqual(saved()?.pendingRead, []);
    assert.equal(saved()?.rows[0]?.unread, true);
  });

  it("tells Hum at most 500 ids at once, in turn", async () => {
    const ids = Array.from(
      { length: NOTIFICATION_READ_BATCH * 2 + 7 },
      (_, i) => `n${i}`,
    );
    const { shelf, saved } = memoryShelf([
      savedRows(ids.map((id) => wire({ id }))),
    ]);
    const { transport, asked } = memoryTransport((a) =>
      a.call === "markRead"
        ? ok({ read: (a.which as string[]).length })
        : ok(page([])),
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport, shelf });
    await inbox.markRead("all");
    assert.deepEqual(
      asked.map((a) => (a.which as string[]).length),
      [NOTIFICATION_READ_BATCH, NOTIFICATION_READ_BATCH, 7],
    );
    assert.deepEqual(
      asked.flatMap((a) => a.which as string[]),
      ids,
    );
    assert.deepEqual(saved()?.pendingRead, []);
    assert.equal(inbox.snapshot().unread.count, 0);
  });

  it("flushes every waiting batch before it asks for the list", async () => {
    const ids = Array.from(
      { length: NOTIFICATION_READ_BATCH + 1 },
      (_, i) => `n${i}`,
    );
    const { shelf } = memoryShelf([savedRows([], ids)]);
    const { transport, asked } = memoryTransport(
      (a) => (a.call === "markRead" ? ok({ read: 1 }) : ok(page([]))),
      false,
    );
    const inbox = createNotificationInbox({ siteId: SITE, transport, shelf });
    await inbox.refresh();
    assert.deepEqual(
      asked.map((a) => [
        a.call,
        a.call === "markRead" ? (a.which as string[]).length : a.filter,
      ]),
      [
        ["markRead", NOTIFICATION_READ_BATCH],
        ["markRead", 1],
        ["list", "all"],
      ],
    );
  });

  it("keeps an offline read mark after returning to a site with a list in flight", async () => {
    const { shelf, saved } = memoryShelf([savedRows([wire()])]);
    const list = held();
    let first = true;
    const { transport } = memoryTransport((a) => {
      if (a.call === "markRead") return unreachable;
      if (first) {
        first = false;
        return list.promise;
      }
      return unreachable;
    });
    const inbox = createNotificationInbox({ siteId: SITE, transport, shelf });
    const refreshing = inbox.refresh();
    await settle();
    inbox.setSite(OTHER);
    inbox.setSite(SITE);
    await inbox.markRead(["n1"]);
    list.resolve(ok(page([wire()])));
    await refreshing;
    assert.deepEqual(saved()?.pendingRead, ["n1"]);
    assert.equal(saved()?.rows[0]?.unread, false);
    assert.equal(inbox.snapshot().rows[0]?.unread, false);
  });

  it("marks only rows still unread", async () => {
    const { shelf } = memoryShelf([
      savedRows([wire({ id: "a" }), wire({ id: "b", unread: false })]),
    ]);
    const { transport, asked } = memoryTransport(() => ok({ read: 1 }));
    const inbox = createNotificationInbox({ siteId: SITE, transport, shelf });
    await inbox.markRead(["b"]);
    assert.deepEqual(asked, []);
  });
});
