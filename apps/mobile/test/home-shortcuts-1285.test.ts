import assert from "node:assert/strict";
import { it } from "node:test";
import {
  createHomeShortcuts,
  type HomeState,
  openingBacklogView,
  type Role,
  type Session,
  sampleSession,
} from "@hum/session";
import {
  type PhoneDestinations,
  phoneHomeDestinations,
} from "../src/home/shortcuts.ts";

const HOME: HomeState = {
  filters: openingBacklogView.filters,
  follows: [],
  position: { section: "pins", offset: 12 },
};

const holding = (...held: Role[]): Session => ({
  ...sampleSession,
  rolesAt: { ...sampleSession.rolesAt, D02: held },
});

function home(session: Session, given: Partial<PhoneDestinations> = {}) {
  const opened: string[] = [];
  const run = (name: string) => () => {
    opened.push(name);
  };
  const now = { session };
  const shortcuts = createHomeShortcuts({
    read: () => ({
      person_id: "person-1",
      session: now.session,
      destinations: phoneHomeDestinations({
        session: now.session,
        ready: { "work-order": true, request: true, flag: true, asset: true },
        runAdd: (action) => opened.push(`add:${action}`),
        selectTab: (tab) => opened.push(`tab:${tab}`),
        openWeek: run("week"),
        openInboxList: (list) => opened.push(`inbox:${list}`),
        openScreen: (screen) => opened.push(`screen:${screen}`),
        openPurchases: run("purchases"),
        openMyRequests: run("my-requests"),
        unread: { inbox: 0, requests: 0 },
        ...given,
      }),
    }),
  });
  return {
    now,
    opened,
    shortcuts,
    ids: () => shortcuts.list().map(({ id }) => id),
  };
}

it("opens each Planner shortcut through the phone's own handlers", () => {
  const { ids, shortcuts, opened } = home(holding("Planner"));
  assert.deepEqual(ids(), [
    "new_work_order",
    "assign_work",
    "flag_equipment",
    "request_triage",
    "inbox",
    "my_requests",
  ]);
  for (const id of ids()) shortcuts.open(id, HOME);
  assert.deepEqual(opened, [
    "add:work-order",
    "week",
    "add:flag",
    "inbox:requests",
    "tab:inbox",
    "my-requests",
  ]);
  assert.deepEqual(shortcuts.back(), HOME);
});

it("keeps a Technician's on-the-spot work order, and a Supervisor out of new and assign", () => {
  assert.ok(home(holding("Technician")).ids().includes("new_work_order"));
  const { ids, shortcuts, opened } = home(holding("Supervisor"));
  assert.ok(!ids().includes("new_work_order"));
  assert.ok(!ids().includes("assign_work"));
  shortcuts.open("work_order_review", HOME);
  shortcuts.open("conflict_review", HOME);
  assert.deepEqual(opened, ["tab:work", "inbox:conflicts"]);
});

it("gives Admin alone people and sites but no purchases", () => {
  const { shortcuts, opened } = home(holding("Admin"));
  assert.equal(shortcuts.open("purchase_approvals", HOME), false);
  shortcuts.open("people", HOME);
  shortcuts.open("site_settings", HOME);
  assert.deepEqual(opened, ["screen:people", "screen:sites"]);
  const manager = home(holding("Manager"));
  assert.equal(manager.shortcuts.open("purchase_approvals", HOME), true);
});

it("gives a Requester a report and their requests, with no Inbox or count", () => {
  const { shortcuts } = home(holding("Requester"), {
    unread: { inbox: 5, requests: 2 },
  });
  assert.deepEqual(shortcuts.list(), [
    { id: "report_problem", unread: null },
    { id: "my_requests", unread: { count: 2, more: false } },
  ]);
});

it("leaves out what the phone can't open now", () => {
  const { ids } = home(holding("Planner"), {
    ready: { "work-order": false, request: false, flag: false, asset: false },
    openWeek: undefined,
    openMyRequests: undefined,
  });
  assert.deepEqual(ids(), ["request_triage", "inbox"]);
});

it("leaves no Inbox count or link after access is revoked", () => {
  const { now, ids, shortcuts, opened } = home(holding("Technician"), {
    unread: { inbox: 5, requests: 0 },
    openMyRequests: undefined,
  });
  assert.ok(ids().includes("inbox"));
  now.session = holding();
  assert.deepEqual(shortcuts.list(), []);
  assert.equal(shortcuts.open("inbox", HOME), false);
  assert.deepEqual(opened, []);
});

it("gives a guest nothing", () => {
  const guest = { ...holding(), guest: { ends_on: "2026-12-31" } };
  assert.deepEqual(home(guest).ids(), []);
});
