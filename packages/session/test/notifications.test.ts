import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isNotificationKind,
  MENTION_KINDS,
  makesNotification,
  NOTIFICATION_EVENTS,
  type NotificationKind,
  notificationPushBody,
  notificationWhat,
  permissions,
} from "../src/index.ts";

const kinds = Object.keys(NOTIFICATION_EVENTS) as NotificationKind[];

describe("notification events (#413)", () => {
  it("sends no email by default for any event (Notifications rule 3)", () => {
    for (const kind of kinds)
      assert.equal(NOTIFICATION_EVENTS[kind].channels.email, false, kind);
  });

  it("makes queue events counts, never feed rows (rule 4)", () => {
    const queues = kinds.filter((k) => NOTIFICATION_EVENTS[k].queue !== null);
    assert.deepEqual(queues.sort(), [
      "approval_waiting",
      "conflict_waiting",
      "request_waiting",
      "review_entry_waiting",
    ]);
    for (const kind of queues) assert.equal(makesNotification(kind), false);
    // Rule 3: an approval that waits is the one count that also pushes.
    for (const kind of queues)
      assert.equal(
        NOTIFICATION_EVENTS[kind].channels.push,
        kind === "approval_waiting",
        kind,
      );
  });

  it("gives a requester's decision no inbox row (rule 1)", () => {
    assert.equal(makesNotification("request_decided"), false);
    assert.equal(NOTIFICATION_EVENTS.request_decided.statusPage, true);
  });

  it("pushes work changes and urgent work, and keeps the rest inbox only", () => {
    const pushed = kinds.filter((k) => NOTIFICATION_EVENTS[k].channels.push);
    assert.deepEqual(pushed.sort(), [
      "approval_rejected",
      "approval_upgrade_summary",
      "approval_waiting",
      "automation_rule_notice",
      "breakdown_on_the_spot",
      "mentioned",
      "priority_one_created",
      "safety_on_the_spot",
      "work_assigned",
      "work_cancelled",
      "work_commented",
      "work_due",
      "work_moved_back",
      "work_on_hold",
      "work_reopened",
      "work_rescheduled",
    ]);
  });

  it("names only actions the role table has", () => {
    for (const kind of kinds) {
      const tell = NOTIFICATION_EVENTS[kind].tell;
      if (tell.kind === "mayDo") assert.ok(tell.action in permissions, kind);
    }
  });

  it("knows its own kinds", () => {
    assert.equal(isNotificationKind("work_assigned"), true);
    assert.equal(isNotificationKind("toString"), false);
    assert.equal(isNotificationKind(""), false);
  });

  it("counts a comment's mention under Mentions (Comments rule 3)", () => {
    assert.deepEqual(MENTION_KINDS, ["mentioned"]);
    assert.equal(makesNotification("mentioned"), true);
    assert.equal(makesNotification("work_commented"), true);
  });

  it("registers the events that can reference more than one kind of record", () => {
    const many = kinds.filter((k) => {
      const record: unknown = NOTIFICATION_EVENTS[k].record;
      return Array.isArray(record);
    });
    assert.deepEqual(many, [
      "mentioned",
      "part_fit_linked",
      "part_fit_removed",
      "automation_rule_notice",
    ]);
    for (const kind of ["part_fit_linked", "part_fit_removed"] as const) {
      assert.deepEqual(NOTIFICATION_EVENTS[kind].record, ["asset", "part"]);
      assert.equal(makesNotification(kind), false);
    }
    assert.deepEqual(NOTIFICATION_EVENTS.mentioned.record, [
      "work_order",
      "request",
      "asset",
      "purchase_order",
    ]);
    assert.deepEqual(NOTIFICATION_EVENTS.automation_rule_notice.record, [
      "work_order",
      "asset",
      "location",
      "pm",
    ]);
    assert.equal(NOTIFICATION_EVENTS.work_commented.record, "work_order");
  });

  it("pushes why Hum paused a rule, and never a rejection's reason (#1504)", () => {
    const params = { rule: "Seal watch", reason: "too_many_runs" };
    const paused = notificationPushBody("automation_rule_paused", params);
    assert.equal(paused, notificationWhat("automation_rule_paused", params));
    assert.notEqual(paused, notificationWhat("automation_rule_paused"));
    assert.ok(
      !notificationPushBody("approval_rejected", {
        by: "Ada Sample",
        reason: "Too dear",
      }).includes("Too dear"),
    );
  });

  it("says what happened in plain words", () => {
    assert.equal(notificationWhat("work_assigned"), "Assigned to you");
    assert.equal(
      notificationWhat("work_assigned", { crew: "Night crew" }),
      "Assigned to Night crew",
    );
    assert.equal(
      notificationWhat("work_moved_back", { status: "approved" }),
      "Moved back to To plan",
    );
    assert.equal(
      notificationWhat("work_rescheduled", {
        day: "2026-12-03",
        shift: "Day shift",
      }),
      "Moved to Thu 3 Dec, Day shift",
    );
    assert.equal(
      notificationWhat("work_rescheduled", { day: null }),
      "Taken off its day",
    );
    assert.equal(
      notificationWhat("priority_one_created"),
      "Priority 1 created",
    );
    assert.equal(notificationWhat("work_due", { due: "today" }), "Due today");
    // A due row reads alone; only its push counts the rest (#748 ruling).
    assert.equal(
      notificationWhat("work_due", { due: "overdue", more: 2 }),
      "Overdue",
    );
    assert.equal(notificationWhat("mentioned"), "Mentioned you");
    assert.equal(
      notificationWhat("mentioned", { who: "Luis Ortega" }),
      "Luis Ortega mentioned you",
    );
    assert.equal(notificationWhat("work_commented"), "Commented");
    assert.equal(
      notificationWhat("work_commented", { who: "Luis Ortega" }),
      "Luis Ortega commented",
    );
    for (const kind of kinds)
      assert.doesNotMatch(notificationWhat(kind), /^session\./, kind);
  });
});
