import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isNotificationKind,
  MENTION_KINDS,
  makesNotification,
  NOTIFICATION_EVENTS,
  type NotificationKind,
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
      "conflict_waiting",
      "request_waiting",
      "review_entry_waiting",
    ]);
    for (const kind of queues) assert.equal(makesNotification(kind), false);
    for (const kind of queues)
      assert.equal(NOTIFICATION_EVENTS[kind].channels.push, false, kind);
  });

  it("gives a requester's decision no inbox row (rule 1)", () => {
    assert.equal(makesNotification("request_decided"), false);
    assert.equal(NOTIFICATION_EVENTS.request_decided.statusPage, true);
  });

  it("pushes work changes and urgent work, and keeps the rest inbox only", () => {
    const pushed = kinds.filter((k) => NOTIFICATION_EVENTS[k].channels.push);
    assert.deepEqual(pushed.sort(), [
      "breakdown_on_the_spot",
      "priority_one_created",
      "safety_on_the_spot",
      "work_assigned",
      "work_cancelled",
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

  it("has no mentions until comments come", () => {
    assert.deepEqual(MENTION_KINDS, []);
  });

  it("says what happened in plain words", () => {
    assert.equal(notificationWhat("work_assigned"), "Assigned to you");
    assert.equal(
      notificationWhat("work_assigned", { crew: "Night crew" }),
      "Assigned to Night crew",
    );
    assert.equal(
      notificationWhat("work_moved_back", { status: "approved" }),
      "Moved back to Approved",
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
    for (const kind of kinds)
      assert.doesNotMatch(notificationWhat(kind), /^session\./, kind);
  });
});
