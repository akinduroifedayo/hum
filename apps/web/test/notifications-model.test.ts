import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  makesNotification,
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationKind,
  type NotificationView,
  notificationWhat,
  sampleSession,
  type WaitingCounts,
  withRole,
} from "@hum/session";
import {
  badgeText,
  groupByDay,
  hasInbox,
  itemOpen,
  kindIcon,
  pendingAssetStep,
  recordTarget,
  rowText,
  upgradeOrderOpen,
  waitingRows,
  whatText,
  whenText,
  whoText,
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
    comment_id: null,
    ...over,
  };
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
});

describe("the sidebar badge", () => {
  it("shows the count, nothing at 0, and + when Hum has more than one page", () => {
    assert.equal(badgeText({ count: 2, more: false }), "2");
    assert.equal(badgeText({ count: 0, more: false }), null);
    assert.equal(badgeText({ count: 50, more: true }), "50+");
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
      mention: null,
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

  it("shows the upgrade's approvals as one row from Hum that opens Approvals (#1481)", () => {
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
    const text = rowText(summary, NOW, TZ);
    assert.equal(text.icon, "approval");
    assert.equal(text.title, "Approvals");
    assert.equal(
      text.what,
      "3 work orders from before the upgrade wait for your approval.",
    );
    assert.equal(text.who, "Hum");
    assert.equal(text.grouped, false);
    assert.deepEqual(recordTarget(summary), { kind: "approvals" });
    const link = upgradeOrderOpen(summary, {
      id: "wo2",
      code: "WO-2",
      title: "Seal",
    });
    assert.equal(link.id, summary.id);
    assert.equal(link.site_id, summary.site_id);
    assert.deepEqual(recordTarget(link), { kind: "work_order", id: "wo2" });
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
        ["mentioned", line, "15:41"],
        ["work_commented", line, "15:42"],
        ["work_commented", tess, "15:43"],
        ["webhook_switched_off", null, "15:44"],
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
      const text = rowText(one, NOW, TZ);
      return [
        text.icon,
        text.what,
        text.who,
        text.mention?.program ?? null,
        text.when.text,
      ];
    });
    // A mention's own sentence holds the program's name and badge.
    assert.deepEqual(shown, [
      ["at", "Mentioned you", null, program, "09:41"],
      [
        "comment",
        "Commented",
        "Integration Line Watch, Technician",
        null,
        "09:42",
      ],
      ["comment", "Commented", "Tess Sample, Technician", null, "09:43"],
      [
        "alert",
        "Webhook switched off after 3 days of failed deliveries",
        "Hum",
        null,
        "09:44",
      ],
    ]);
  });

  it("says what an automation rule's notice is about, then the rule, from Hum (#1494)", () => {
    const text = rowText(
      row({
        kind: "automation_rule_notice",
        what: {
          kind: "automation_rule_notice",
          key: "session.notifications.what.byAutomationRule",
          params: { rule: "Line 3 breakdowns", started_by: "asset_changed" },
        },
        actor: null,
      }),
      NOW,
      TZ,
    );
    assert.equal(text.icon, "source-automation");
    assert.equal(text.what, "Asset changed · rule “Line 3 breakdowns”");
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
  it("says that a webhook was switched off, from Hum, with the alert icon", () => {
    const what = {
      kind: "webhook_switched_off" as const,
      key: "webhookSwitchedOff",
      params: {},
    };
    const text = rowText(
      row({
        kind: what.kind,
        what,
        code: null,
        title: "Line board",
        actor: null,
      }),
      NOW,
      TZ,
    );
    assert.deepEqual(
      [text.icon, text.title, text.what, text.who],
      [
        "alert",
        "Line board",
        "Webhook switched off after 3 days of failed deliveries",
        "Hum",
      ],
    );
  });

  it("opens a webhook that was switched off at its own row", () => {
    assert.deepEqual(
      recordTarget(row({ record_table: "webhook", record_id: "w1" })),
      { kind: "webhook", id: "w1" },
    );
  });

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
    for (const table of ["location", "pm"] as const)
      assert.deepEqual(
        recordTarget(row({ record_table: table, record_id: "r1" })),
        { kind: table, id: "r1" },
      );
    for (const table of ["meter_reading", "site", "not_a_table"]) {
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

  it("opens a finished export by its run, at the run's own site", () => {
    for (const kind of [
      "report_export_ready",
      "report_export_failed",
    ] as const) {
      const made = row({ kind, record_table: "report_run", record_id: "r1" });
      assert.deepEqual(recordTarget(made), {
        kind: "report_export",
        run: "r1",
        siteId: made.site_id,
      });
      assert.deepEqual(recordTarget({ ...made, site_id: null }), {
        kind: "notifications",
      });
    }
  });

  it("opens a ready or failed report by its run, at the run's own site", () => {
    for (const kind of ["report_ready", "report_failed"] as const) {
      const made = row({ kind, record_table: "report_run", record_id: "r1" });
      assert.deepEqual(recordTarget(made), {
        kind: "report_run",
        run: "r1",
        siteId: made.site_id,
      });
      assert.deepEqual(recordTarget({ ...made, site_id: null }), {
        kind: "notifications",
      });
    }
  });

  it("opens the automation rule Hum paused, on its own site's rules", () => {
    const paused = row({
      kind: "automation_rule_paused",
      record_table: "automation_rule",
      record_id: "rule-1",
    });
    assert.deepEqual(recordTarget(paused), {
      kind: "automation_rule",
      id: "rule-1",
      siteId: paused.site_id,
    });
    assert.deepEqual(recordTarget({ ...paused, site_id: null }), {
      kind: "notifications",
    });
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
        // Web has no Home to open yet, so its default lands there too (#1282).
        if (kind === "home_default_changed") continue;
        const target = recordTarget(
          row({ kind, record_table: table, record_id: "x1" }),
        );
        assert.notEqual(target.kind, "notifications", `${kind} on ${table}`);
      }
    }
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
