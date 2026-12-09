import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  guestView,
  inviteGuestProblem,
  mayInviteGuest,
  parseGuestError,
  parseGuestInvited,
  viewerMay,
} from "../src/guests.ts";
import { mayAttachMedia } from "../src/media.ts";
import { type TodayOrder, todayLists } from "../src/today.ts";
import { mayLogTime } from "../src/work-order-time.ts";

// Contractor guests (#176; Assets rule 8). Sample: Kai Brandt of Northside
// Mechanical at Lakeside Plant, Dana Reyes leading the work.

const KAI = "00000000-0000-4000-8000-00000000ca10";
const DANA = "00000000-0000-4000-8000-00000000da0a";

describe("inviting a guest", () => {
  const ok = {
    name: "Kai Brandt",
    email: "kai@northside.example",
    ends_on: "2026-12-31",
  };

  it("needs a name, an email and an end date no earlier than the site's today", () => {
    assert.equal(inviteGuestProblem(ok, "2026-12-07"), null);
    assert.equal(
      inviteGuestProblem({ ...ok, ends_on: "2026-12-07" }, "2026-12-07"),
      null,
    );
    assert.deepEqual(inviteGuestProblem({ ...ok, name: " " }, "2026-12-07"), {
      field: "name",
      problem: "blank",
    });
    assert.deepEqual(
      inviteGuestProblem({ ...ok, email: "kai" }, "2026-12-07"),
      {
        field: "email",
        problem: "bad_email",
      },
    );
    assert.deepEqual(inviteGuestProblem({ ...ok, ends_on: "" }, "2026-12-07"), {
      field: "ends_on",
      problem: "blank",
    });
    assert.deepEqual(
      inviteGuestProblem({ ...ok, ends_on: "2026-02-30" }, "2026-12-07"),
      {
        field: "ends_on",
        problem: "bad_date",
      },
    );
    assert.deepEqual(
      inviteGuestProblem({ ...ok, ends_on: "2026-12-06" }, "2026-12-07"),
      {
        field: "ends_on",
        problem: "date_passed",
      },
    );
  });

  it("is for a Planner, Supervisor, Manager or Admin (PR #215)", () => {
    assert.deepEqual(
      (
        [
          "Technician",
          "Planner",
          "Supervisor",
          "Manager",
          "Admin",
          "Viewer",
        ] as const
      ).map((r) => mayInviteGuest([r])),
      [false, true, true, true, true, false],
    );
  });

  it("reads the answers: a guest to assign on a taken email, and nothing on a staff one", () => {
    const guest = {
      id: KAI,
      name: "Kai Brandt",
      access: "invited",
      ends_on: "2026-12-31",
      ended: null,
    };
    assert.deepEqual(parseGuestError({ error: "email_taken", guest }), {
      error: "email_taken",
      guest,
    });
    assert.deepEqual(parseGuestError({ error: "email_taken" }), {
      error: "email_taken",
    });
    assert.equal(
      parseGuestError({ error: "invalid", field: "ends_on", problem: "weird" }),
      null,
    );
    const invited = parseGuestInvited({
      guest,
      link: {
        kind: "invite",
        token: "7Q4M-XK2P-91RD-3FZA",
        expires_at: "2026-12-14T00:00:00Z",
      },
    });
    assert.equal(invited.guest.name, "Kai Brandt");
    assert.equal(invited.emailing, null);
    assert.deepEqual(
      parseGuestInvited({
        guest,
        link: invited.link,
        emailing: { to: "kai@example.com" },
      }).emailing,
      { to: "kai@example.com" },
    );
    assert.throws(() =>
      parseGuestInvited({
        guest,
        link: { kind: "reset", token: "x", expires_at: "y" },
      }),
    );
  });
});

describe("a guest on their assigned work", () => {
  const order = {
    lead_id: DANA,
    assignee_ids: [KAI],
    crew_id: null,
  };

  it("holds the technician's row there and nothing else", () => {
    const guest = { roles: [], guest: true };
    assert.equal(viewerMay(guest, "startAndCompleteWork"), true);
    assert.equal(viewerMay(guest, "readSiteRecords"), true);
    for (const action of [
      "closeWorkOrders",
      "planWorkOrders",
      "markPermitOrLockoutCheck",
      "settleOwnConflict",
    ] as const)
      assert.equal(viewerMay(guest, action), false, action);
    assert.equal(viewerMay({ roles: [] }, "startAndCompleteWork"), false);
    assert.equal(mayLogTime(order, KAI, [], [], true), true);
    assert.equal(mayLogTime(order, KAI, [], []), false);
    assert.equal(
      mayLogTime({ ...order, assignee_ids: [] }, KAI, [], [], true),
      false,
    );
    assert.equal(mayAttachMedia([], true), true);
    assert.equal(mayAttachMedia([]), false);
  });

  it("sees no one else on it", () => {
    assert.deepEqual(
      guestView(
        { ...order, crew_id: "crew-a", assignee_ids: [DANA, KAI] },
        KAI,
      ),
      {
        lead_id: null,
        crew_id: null,
        assignee_ids: [KAI],
      },
    );
  });

  it("lists every assigned work order on Today, whatever its day, until it closes", () => {
    let n = 0;
    const wo = (over: Partial<TodayOrder>): TodayOrder => ({
      id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
      code: `WO-${1000 + n}`,
      status: "scheduled",
      status_since: "2026-12-02T15:00:00.000Z",
      priority: 3,
      finish_by: "2026-12-10T14:00:00.000Z",
      lead_id: null,
      assignee_ids: [KAI],
      crew_id: null,
      scheduled_day: "2026-12-20",
      scheduled_shift_id: null,
      scheduled_start_time: null,
      ...over,
    });
    const later = wo({});
    const unplanned = wo({ status: "approved", scheduled_day: null });
    const working = wo({ status: "in_progress" });
    const waiting = wo({ status: "complete" });
    const closed = wo({ status: "closed" });
    const cancelled = wo({ status: "cancelled" });
    const theirs = wo({ assignee_ids: [DANA] });
    const lists = todayLists(
      [later, unplanned, working, waiting, closed, cancelled, theirs],
      {
        personId: KAI,
        guest: true,
        crews: [],
        shifts: [],
        now: new Date("2026-12-03T14:05:00.000Z"),
        timeZone: "America/Chicago",
        worked: new Set(),
        completions: new Map(),
      },
    );
    assert.deepEqual(
      lists.active.map((w) => w.id),
      [working.id],
    );
    assert.deepEqual(
      lists.up_next.map((w) => w.id).sort(),
      [later.id, unplanned.id].sort(),
    );
    assert.deepEqual(
      lists.done.map((w) => w.id),
      [waiting.id],
    );
  });
});
