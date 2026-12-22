import assert from "node:assert/strict";
import { it } from "node:test";
import {
  createHomeShortcuts,
  createMonitor,
  type HomeAccess,
  type HomeDestinations,
  type HomeState,
  homeShortcutIds,
  homeSummary,
  type MonitorSlot,
  type MonitorState,
  openingBacklogView,
  type Role,
  type Session,
  sampleSession,
} from "../src/index.ts";

const AT = "2026-12-22T15:00:00.000Z";
const SITE = "00000000-0000-4000-8000-000000000d02";
const HOME: HomeState = {
  filters: { ...openingBacklogView.filters, asset: "asset-1" },
  follows: ["maintenance"],
  position: { section: "low_stock", offset: 40 },
};

const holding = (...held: Role[]): Session => ({
  ...sampleSession,
  rolesAt: { D02: held, T01: ["Viewer"] },
});

function home(session: Session) {
  const opened: string[] = [];
  const everywhere: HomeDestinations = Object.fromEntries(
    homeShortcutIds.map((id) => [id, { open: () => opened.push(id) }]),
  );
  const access: HomeAccess = {
    person_id: "person-1",
    session,
    destinations: everywhere,
  };
  const shortcuts = createHomeShortcuts({ read: () => access });
  const ids = () => shortcuts.list().map(({ id }) => id);
  return { access, everywhere, shortcuts, ids, opened };
}

const EVERYONE = ["new_work_order", "inbox", "my_requests"];
const expected: [held: Role[], ids: string[]][] = [
  [["Requester"], ["report_problem"]],
  [["Viewer"], []],
  [["Technician"], ["report_problem", "flag_equipment"]],
  [
    ["Planner"],
    ["assign_work", "report_problem", "flag_equipment", "request_triage"],
  ],
  [["Storekeeper"], ["report_problem", "flag_equipment"]],
  [
    ["Supervisor"],
    [
      "report_problem",
      "flag_equipment",
      "work_order_review",
      "conflict_review",
    ],
  ],
  [
    ["Manager"],
    [
      "report_problem",
      "flag_equipment",
      "work_order_review",
      "conflict_review",
      "purchase_approvals",
    ],
  ],
  [
    ["Admin"],
    [
      "report_problem",
      "flag_equipment",
      "work_order_review",
      "conflict_review",
      "people",
      "site_settings",
    ],
  ],
];

for (const [held, ids] of expected)
  it(`gives ${held.join()} its own shortcuts where every destination exists`, () => {
    assert.deepEqual(
      home(holding(...held)).ids(),
      homeShortcutIds.filter((id) => [...EVERYONE, ...ids].includes(id)),
    );
  });

it("combines the roles a person holds", () => {
  const ids = home(holding("Planner", "Supervisor", "Manager", "Admin")).ids();
  assert.deepEqual(ids, [...homeShortcutIds]);
});

it("gives a guest nothing, whatever destinations exist", () => {
  const { ids } = home({
    ...holding(),
    guest: { ends_on: "2026-12-31" },
  });
  assert.deepEqual(ids(), []);
});

it("leaves out a shortcut whose destination isn't there", () => {
  const { access, shortcuts, ids, opened } = home(holding("Planner"));
  access.destinations = { inbox: { open: () => opened.push("inbox") } };
  assert.deepEqual(ids(), ["inbox"]);
  assert.equal(shortcuts.open("assign_work", HOME), false);
  assert.deepEqual(opened, []);
});

it("shows only a known unread count, and keeps Inbox apart from request updates", () => {
  const { access, shortcuts } = home(holding("Technician"));
  const open = () => {};
  const unread = () =>
    Object.fromEntries(shortcuts.list().map((s) => [s.id, s.unread]));
  access.destinations = {
    inbox: { open, unread: { count: 50, more: true } },
    my_requests: { open, unread: { count: 2, more: false } },
  };
  assert.deepEqual(unread(), {
    inbox: { count: 50, more: true },
    my_requests: { count: 2, more: false },
  });
  access.destinations = {
    inbox: { open, unread: { count: 0, more: false } },
    my_requests: { open },
  };
  assert.deepEqual(unread(), { inbox: null, my_requests: null });
});

it("drops the shortcut, its count and its action once rights go", () => {
  const { access, shortcuts, ids, opened } = home(holding("Manager"));
  access.destinations = {
    ...access.destinations,
    inbox: {
      open: () => opened.push("inbox"),
      unread: { count: 4, more: false },
    },
  };
  assert.ok(ids().includes("purchase_approvals"));
  access.session = holding("Admin");
  access.destinations = { ...access.destinations, inbox: undefined };
  assert.ok(!ids().includes("purchase_approvals"));
  assert.ok(!ids().includes("inbox"));
  assert.equal(shortcuts.open("purchase_approvals", HOME), false);
  assert.equal(shortcuts.open("inbox", HOME), false);
  assert.deepEqual(opened, []);
  assert.equal(shortcuts.back(), null);
});

it("follows the site: rights at one site open nothing at another", () => {
  const { access, shortcuts, ids } = home(holding("Planner"));
  assert.ok(ids().includes("assign_work"));
  access.session = { ...access.session, currentSiteCode: "T01" };
  assert.ok(!ids().includes("assign_work"));
  assert.equal(shortcuts.open("assign_work", HOME), false);
});

it("returns to the same Home once", () => {
  const { shortcuts, opened } = home(holding("Planner"));
  assert.equal(shortcuts.open("assign_work", HOME), true);
  assert.deepEqual(opened, ["assign_work"]);
  assert.deepEqual(shortcuts.back(), HOME);
  assert.equal(shortcuts.back(), null);
});

it("opens a job's full record and returns to the same job, filters and place", () => {
  const { access, shortcuts, opened } = home(holding("Technician"));
  assert.equal(shortcuts.openJob("job-1", HOME), false);
  access.openJob = (id) => opened.push(id);
  assert.equal(shortcuts.openJob("job-1", HOME), true);
  assert.deepEqual(opened, ["job-1"]);
  assert.deepEqual(shortcuts.back(), { ...HOME, job: "job-1" });
  assert.equal(shortcuts.back(), null);
});

it("opens no job record for someone who can't read site records", () => {
  const { access, shortcuts, opened } = home(holding("Requester"));
  access.openJob = (id) => opened.push(id);
  assert.equal(shortcuts.openJob("job-1", HOME), false);
  access.session = { ...holding(), guest: { ends_on: "2026-12-31" } };
  assert.equal(shortcuts.openJob("job-1", HOME), true);
  assert.deepEqual(opened, ["job-1"]);
});

const changes: [what: string, change: (access: HomeAccess) => void][] = [
  [
    "another person signs in",
    (access) => {
      access.person_id = "person-2";
    },
  ],
  [
    "the site changes",
    (access) => {
      access.session = { ...access.session, currentSiteCode: "T01" };
    },
  ],
  [
    "site records can no longer be read",
    (access) => {
      access.session = holding("Requester");
    },
  ],
];
for (const [what, change] of changes)
  it(`forgets the earlier Home when ${what}`, () => {
    const { access, shortcuts } = home(holding("Planner"));
    shortcuts.open("assign_work", HOME);
    change(access);
    assert.equal(shortcuts.back(), null);
  });

function monitorState(): MonitorState {
  const monitor = createMonitor({
    reads: {
      widget: async () => ({ kind: "failed", reason: "failed" }),
      pin: async () => ({ kind: "failed", reason: "failed" }),
    },
    filters: openingBacklogView.filters,
  });
  const state = monitor.current();
  monitor.close();
  return state;
}

function slot<T>(
  data: T,
  given: Partial<MonitorSlot<T>> = {},
  site_id = SITE,
): MonitorSlot<T> {
  return {
    value: { site_id, as_of: AT, filters: openingBacklogView.filters, data },
    failure: null,
    refreshing: false,
    stale: false,
    expired: false,
    ...given,
  };
}

const item = {
  target_id: "target-1",
  part: { id: "part-1", code: "P-1", name: "Belt", stock_unit: "each" },
  storeroom: { id: "room-1", name: "Main" },
  available: 1,
  minimum: 2,
  maximum: 5,
};

it("sums up the site for an Admin, telling zero, unread and failed apart", () => {
  const opening = monitorState();
  const state: MonitorState = {
    ...opening,
    widgets: {
      ...opening.widgets,
      assigned_work: slot({ scope: "site", orders: [] }),
      low_stock: slot(
        { items: [item, { ...item, target_id: "target-2", maximum: null }] },
        { failure: "failed", stale: true },
      ),
      maintenance: {
        value: null,
        failure: "no_connection",
        refreshing: false,
        stale: false,
        expired: true,
      },
    },
  };
  const unread = { count: null, as_of: null, stale: false };
  assert.deepEqual(homeSummary(holding("Admin"), state), {
    assigned_work: { count: 0, as_of: AT, stale: false, failure: null },
    maintenance: { ...unread, failure: "no_connection" },
    low_stock: { count: 2, as_of: AT, stale: true, failure: "failed" },
    backlog: { ...unread, failure: null },
  });
});

it("gives no summary without Admin or after access is lost, and no other site's figures", () => {
  const opening = monitorState();
  for (const role of ["Supervisor", "Manager", "Planner"] as const)
    assert.equal(homeSummary(holding(role), opening), null);
  assert.equal(
    homeSummary(holding("Admin"), { ...opening, lost: "access" }),
    null,
  );
  const elsewhere: MonitorState = {
    ...opening,
    widgets: {
      ...opening.widgets,
      low_stock: slot({ items: [item] }, {}, "another-site"),
    },
  };
  const summary = homeSummary(holding("Admin"), elsewhere);
  assert.equal(summary?.low_stock.count, null);
});
