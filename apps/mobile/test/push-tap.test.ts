import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NotificationView } from "../src/inbox/notifications-api.ts";
import type { TapTarget } from "../src/push/receive.ts";
import { type TapPlace, tapPlan } from "../src/push/tap.ts";

// A tapped push in the shell (#414): DESIGN.md "Push notifications" (site
// switch first, the rule 9 fetching state named by its code, a placeholder
// opening the Inbox at the top of the feed). Sample: Northfield Foods.

const DALLAS = { id: "5e1f2a3b-4c5d-4e6f-8a7b-9c0d1e2f3a4b", code: "DAL02" };
const TULSA = { id: "8c7b6a59-4d3e-4f2a-9b1c-0d9e8f7a6b5c", code: "TUL01" };

function record(over: Partial<Extract<TapTarget, { kind: "record" }>> = {}) {
  return {
    kind: "record",
    table: "work_order",
    id: "wo-1042",
    siteId: DALLAS.id,
    code: "WO-1042",
    ...over,
  } as const;
}

function place(over: Partial<TapPlace> = {}): TapPlace {
  return {
    siteId: DALLAS.id,
    sites: [DALLAS, TULSA],
    rows: [],
    onPhone: () => false,
    ...over,
  };
}

function row(over: Partial<NotificationView> = {}): NotificationView {
  return {
    id: "n1",
    site_id: DALLAS.id,
    kind: "work_assigned",
    record_table: "work_order",
    record_id: "wo-1042",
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

const inboxTop = {
  switchSite: null,
  tab: "inbox",
  scrollToTop: true,
  open: null,
};

const codeOf = (open: ReturnType<typeof tapPlan>["open"]) =>
  open && "code" in open ? open.code : null;

describe("tapPlan", () => {
  it("switches to the record's site first when another site is open", () => {
    assert.deepEqual(tapPlan(record(), place({ siteId: TULSA.id })), {
      switchSite: DALLAS.code,
      tab: "inbox",
      scrollToTop: false,
      open: null,
    });
  });

  it("names a record that isn't on the phone by the push's code", () => {
    assert.deepEqual(tapPlan(record(), place()), {
      switchSite: null,
      tab: "inbox",
      scrollToTop: false,
      open: {
        kind: "fetch",
        table: "work_order",
        id: "wo-1042",
        code: "WO-1042",
        name: "Work order",
      },
    });
  });

  it("opens a record on the phone with its feed row's words", () => {
    assert.deepEqual(
      tapPlan(
        record({ code: null }),
        place({ rows: [row()], onPhone: () => true }),
      ).open,
      {
        kind: "open",
        table: "work_order",
        id: "wo-1042",
        code: "WO-1042",
        name: "Boiler B-1 low water trip",
      },
    );
  });

  it("stays at the open site for a site the person doesn't have, or none", () => {
    for (const siteId of ["0f0e0d0c-0000-4000-8000-000000000000", null]) {
      const plan = tapPlan(record({ siteId }), place());
      assert.equal(plan.switchSite, null);
      assert.equal(plan.open?.kind, "fetch");
    }
  });

  it("falls back to the record's noun with no code at all", () => {
    assert.equal(
      codeOf(tapPlan(record({ code: null }), place()).open),
      "Work order",
    );
  });

  it("opens the Inbox at the top for a placeholder", () => {
    assert.deepEqual(tapPlan({ kind: "inbox" }, place()), inboxTop);
  });

  it("opens the Inbox at the top, without switching, for a record the phone has no page for", () => {
    assert.deepEqual(
      tapPlan(record({ table: "document", siteId: TULSA.id }), place()),
      inboxTop,
    );
  });

  it("opens the rule Hum paused, at its own site (#1760)", () => {
    const pause = record({
      table: "automation_rule",
      id: "rule-1",
      code: null,
    });
    assert.deepEqual(tapPlan(pause, place({ siteId: TULSA.id })), {
      switchSite: DALLAS.code,
      tab: "inbox",
      scrollToTop: false,
      open: null,
    });
    // Hum has the rule and the phone never does, so nothing waits for a sync.
    assert.deepEqual(tapPlan(pause, place()).open, {
      kind: "open",
      table: "automation_rule",
      id: "rule-1",
      code: null,
      name: "",
    });
    // Hum would look for it at the open site, where it isn't.
    for (const siteId of ["0f0e0d0c-0000-4000-8000-000000000000", null])
      assert.deepEqual(tapPlan({ ...pause, siteId }, place()), inboxTop);
  });
});
