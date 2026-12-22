import assert from "node:assert/strict";
import { it } from "node:test";
import {
  createHomeShortcuts,
  type HomeState,
  openingBacklogView,
  type Role,
  type Session,
  sampleSession,
  withRole,
} from "@hum/session";
import type { CommandId } from "../src/command-menu-model.ts";
import {
  type WebDestinations,
  webHomeDestinations,
} from "../src/home-shortcuts.ts";

const HOME: HomeState = {
  filters: openingBacklogView.filters,
  follows: [],
  position: { section: "backlog", offset: 0 },
};

function home(role: Role, given: Partial<WebDestinations> = {}) {
  const opened: string[] = [];
  const run = (name: string) => () => {
    opened.push(name);
  };
  const commands: CommandId[] = [
    "work-orders",
    "request-triage",
    "assets",
    "planner-week",
    "pms",
    "parts",
    "purchases",
    "reports",
    "notifications",
    "conflict-inbox",
    "notification-settings",
  ];
  const shell = (session: Session): WebDestinations => ({
    session,
    online: true,
    gates: {
      workOrders: true,
      triage: true,
      notifications: true,
      conflictInbox: true,
      notificationSettings: true,
    },
    runs: Object.fromEntries(
      commands.map((id) => [id, run(id)]),
    ) as WebDestinations["runs"],
    openBoard: (board) => opened.push(`board:${board}`),
    settings: { onPeople: run("people"), onSites: run("sites") },
    unread: { count: 0, more: false },
    ...given,
  });
  const now = { session: withRole(sampleSession, role) };
  const shortcuts = createHomeShortcuts({
    read: () => ({
      person_id: "person-1",
      session: now.session,
      destinations: webHomeDestinations(shell(now.session)),
    }),
  });
  return {
    now,
    opened,
    shortcuts,
    ids: () => shortcuts.list().map(({ id }) => id),
  };
}

it("opens the Planner's form, week and triage through the shell's own handlers", () => {
  const { ids, shortcuts, opened } = home("Planner");
  assert.deepEqual(ids(), [
    "new_work_order",
    "assign_work",
    "request_triage",
    "inbox",
  ]);
  for (const id of ids()) shortcuts.open(id, HOME);
  assert.deepEqual(opened, [
    "board:new",
    "planner-week",
    "request-triage",
    "notifications",
  ]);
});

it("lets a Supervisor review but not create or assign", () => {
  const { ids, shortcuts, opened } = home("Supervisor");
  assert.deepEqual(ids(), ["work_order_review", "conflict_review", "inbox"]);
  assert.equal(shortcuts.open("new_work_order", HOME), false);
  assert.equal(shortcuts.open("assign_work", HOME), false);
  assert.deepEqual(opened, []);
});

it("opens purchase decisions for a Manager and never for Admin alone", () => {
  const manager = home("Manager");
  assert.equal(manager.shortcuts.open("purchase_approvals", HOME), true);
  assert.deepEqual(manager.opened, ["purchases"]);
  const admin = home("Admin");
  assert.deepEqual(admin.ids(), [
    "work_order_review",
    "conflict_review",
    "people",
    "site_settings",
    "inbox",
  ]);
  assert.equal(admin.shortcuts.open("purchase_approvals", HOME), false);
  admin.shortcuts.open("people", HOME);
  admin.shortcuts.open("site_settings", HOME);
  assert.deepEqual(admin.opened, ["people", "sites"]);
});

it("offers no new work order offline, as its button does", () => {
  const { ids } = home("Planner", { online: false });
  assert.deepEqual(ids(), ["assign_work", "request_triage", "inbox"]);
});

it("links Inbox only where the shell shows it", () => {
  const unread = { count: 3, more: false };
  const { shortcuts } = home("Technician", { unread });
  assert.deepEqual(shortcuts.list(), [{ id: "inbox", unread }]);
  const without = home("Technician", {
    unread,
    gates: {
      workOrders: true,
      triage: true,
      notifications: false,
      conflictInbox: false,
      notificationSettings: false,
    },
  });
  assert.deepEqual(without.shortcuts.list(), []);
});

it("refuses a shortcut pressed after the role is taken away", () => {
  const { now, shortcuts, opened } = home("Planner");
  now.session = withRole(sampleSession, "Viewer");
  assert.equal(shortcuts.open("new_work_order", HOME), false);
  assert.deepEqual(opened, []);
});
