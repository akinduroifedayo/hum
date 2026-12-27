import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createNotificationInbox,
  effectiveChannels,
  type InboxReads,
  type InboxTransport,
  NOTIFICATION_SETTING_KINDS,
  notificationEventLabel,
  notificationPushBody,
  notificationWhat,
  parseNotification,
  parseNotificationChoices,
  parseSiteNotificationDefaults,
  parseWaitingCounts,
  ruleThreeChannels,
  siteChannels,
} from "../src/index.ts";

const SITE = "11111111-1111-4111-8111-111111111111";
const APPROVAL = "22222222-2222-4222-8222-222222222222";

describe("what an approval says (#1488, DESIGN.md Who is told)", () => {
  it("says that it waits, and who or what asked", () => {
    const waiting = (params = {}) =>
      notificationPushBody("approval_waiting", params);
    assert.equal(
      waiting({ asked_by: "Priya Nair" }),
      "Waiting for your approval. Asked by Priya Nair.",
    );
    assert.equal(
      waiting({ pm: "Monthly gearbox check" }),
      "Waiting for your approval. Raised by the PM Monthly gearbox check.",
    );
    assert.equal(waiting(), "Waiting for your approval.");
    assert.equal(
      waiting({ asked_by: "Priya Nair", started_first: true }),
      "Started before approval. It’s emergency work, so it didn’t wait for you.",
    );
  });

  it("says what came of it, and that it can start only while it can", () => {
    const by = "Sam Kim";
    assert.equal(
      notificationWhat("approval_approved", { by, can_start: true }),
      "Approved by Sam Kim. It can start once its other checks are met.",
    );
    assert.equal(
      notificationWhat("approval_approved", { by, can_start: false }),
      "Approved by Sam Kim.",
    );
    assert.equal(
      notificationWhat("approval_reassigned", { by, to: "Omar Haddad" }),
      "The approval moved to Omar Haddad. Reassigned by Sam Kim.",
    );
  });

  it("gives the reason in the inbox and never in a push", () => {
    const params = { by: "Grace Mensah", reason: "Wait for the shutdown" };
    assert.equal(
      notificationWhat("approval_rejected", params),
      "Rejected by Grace Mensah. Wait for the shutdown",
    );
    assert.equal(
      notificationPushBody("approval_rejected", params),
      "Rejected by Grace Mensah.",
    );
  });
});

describe("the two settings for approvals (DESIGN.md Who is told)", () => {
  const outcomes = [
    "approval_approved",
    "approval_rejected",
    "approval_reassigned",
  ] as const;

  it("lists one row for what waits and one for what came of it", () => {
    assert.deepEqual(
      NOTIFICATION_SETTING_KINDS.filter((kind) => kind.startsWith("approval")),
      ["approval_waiting", "approval_rejected"],
    );
    assert.equal(
      notificationEventLabel("approval_waiting"),
      "Approvals waiting for me",
    );
    for (const kind of outcomes)
      assert.equal(
        notificationEventLabel(kind),
        "Approved, rejected or reassigned",
      );
    for (const kind of ["approval_approved", "approval_reassigned"]) {
      assert.equal(parseNotificationChoices({ [kind]: { push: true } }), null);
      assert.equal(
        parseSiteNotificationDefaults({ [kind]: { push: true, email: true } }),
        null,
      );
    }
  });

  it("counts the upgrade's work, and sends it by the choice for what waits (#1481)", () => {
    const kind = "approval_upgrade_summary";
    assert.equal(
      notificationWhat(kind, { count: 1 }),
      "1 work order from before the upgrade waits for your approval.",
    );
    assert.equal(
      notificationPushBody(kind, { count: 3 }),
      "3 work orders from before the upgrade wait for your approval.",
    );
    assert.equal(notificationEventLabel(kind), "Approvals waiting for me");
    // No setting of its own to save.
    assert.equal(parseNotificationChoices({ [kind]: { push: true } }), null);
    assert.deepEqual(siteChannels(kind, {}), { push: true, email: false });
    const off = { approval_waiting: { push: false, email: true } };
    const on = { approval_waiting: { push: true, email: false } };
    for (const [choices, defaults] of [
      [off, on],
      [{}, off],
      [on, off],
    ] as const)
      assert.deepEqual(
        effectiveChannels(kind, choices, defaults, true),
        effectiveChannels("approval_waiting", choices, defaults, true),
      );
  });

  it("starts with a push for what waits and for a rejection, and no email", () => {
    const rejected = { push: true, email: false };
    assert.deepEqual(ruleThreeChannels("approval_waiting"), rejected);
    assert.deepEqual(ruleThreeChannels("approval_rejected"), rejected);
    for (const kind of ["approval_approved", "approval_reassigned"] as const)
      assert.deepEqual(siteChannels(kind, {}), { push: false, email: false });
  });

  it("lets one choice cover all three, and pushes only a rejection whatever is chosen", () => {
    const on = { approval_rejected: { push: true, email: true } };
    const off = { approval_rejected: { push: false, email: false } };
    for (const kind of outcomes) {
      const push = kind === "approval_rejected";
      assert.deepEqual(effectiveChannels(kind, on, {}, true), {
        push,
        email: true,
      });
      assert.deepEqual(effectiveChannels(kind, {}, on, true), {
        push,
        email: true,
      });
      assert.deepEqual(effectiveChannels(kind, off, on, true), {
        push: false,
        email: false,
      });
    }
  });
});

describe("approvals in the inbox's answers", () => {
  it("reads the approvals that wait, and an older Hum that sends none", () => {
    const others = { requests: null, conflicts: null, review: null };
    const approvals = {
      count: 4,
      oldest_at: "2026-12-24T13:00:00Z",
      oldest_age_seconds: 172800,
    };
    assert.deepEqual(
      parseWaitingCounts({ ...others, approvals }).approvals,
      approvals,
    );
    assert.equal(parseWaitingCounts(others).approvals, null);
  });

  it("keeps the approval's id and its words' values", () => {
    const params = { by: "Grace Mensah", reason: "Wait for the shutdown" };
    const row = parseNotification({
      id: "n1",
      site_id: SITE,
      kind: "approval_rejected",
      record_table: "work_order",
      record_id: "w1",
      approval_id: APPROVAL,
      code: "WO-0142",
      title: "Replace press seal",
      what: { kind: "approval_rejected", key: "k", params },
      actor: { name: "Grace Mensah", role: "Manager" },
      at: "2026-12-26T08:00:00Z",
      first_at: "2026-12-26T08:00:00Z",
      unread: true,
      update_count: 1,
      items: [],
    });
    assert.equal(row.approval_id, APPROVAL);
    assert.deepEqual(row.what.params, params);
  });
});

describe("telling Hum that the list was opened (Approval rule 7)", () => {
  function reads() {
    const asked: [string, boolean][] = [];
    const list: InboxTransport["list"] = async (
      _site,
      filter,
      before,
      opened,
    ) => {
      asked.push([before ? "older" : filter, opened === true]);
      return {
        kind: "ok",
        body: { notifications: [], next: before ? null : "c" },
      };
    };
    return { asked, list };
  }

  it("says so for the list a person opened, and never for a badge or a timer", async () => {
    const { asked, list } = reads();
    const timer = reads();
    const inbox = createNotificationInbox({
      siteId: SITE,
      transport: { list, markRead: async () => ({ kind: "unreachable" }) },
    });
    await inbox.refresh("counts");
    await inbox.refresh();
    assert.deepEqual(asked.splice(0), [
      ["unread", false],
      ["all", false],
      ["unread", false],
    ]);
    await inbox.refresh("feed");
    await inbox.loadMore();
    assert.deepEqual(asked, [
      ["all", true],
      ["older", true],
    ]);
    const automatic: InboxReads = { list: timer.list };
    await inbox.refresh("feed", automatic);
    assert.deepEqual(timer.asked, [["all", false]]);
  });
});
