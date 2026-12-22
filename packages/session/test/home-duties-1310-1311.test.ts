import assert from "node:assert/strict";
import { it } from "node:test";
import {
  createMonitor,
  crewHomeView,
  currentSite,
  type MonitorReads,
  mayReadShortages,
  openingBacklogView,
  type Role,
  sampleSession,
} from "../src/index.ts";
import { siteHomeScope } from "../src/site-home.ts";

const failed = async () => ({ kind: "failed" }) as const;
const reads = { performance: failed, breakdown: failed, approvals: failed };

const holding = (...held: Role[]) => ({
  ...sampleSession,
  rolesAt: { ...sampleSession.rolesAt, [sampleSession.currentSiteCode]: held },
});
const unread = async () => ({ kind: "failed", reason: "failed" }) as const;
const monitorReads: MonitorReads = { widget: unread, pin: unread };
const monitor = createMonitor({
  reads: monitorReads,
  filters: openingBacklogView.filters,
});
const idle = monitor.current();
monitor.close();
const crewRead = {
  ...idle,
  widgets: {
    ...idle.widgets,
    crew: {
      value: {
        site_id: currentSite(sampleSession).id,
        as_of: "2026-12-22T15:00:00.000Z",
        filters: openingBacklogView.filters,
        data: {
          today: "2026-12-22",
          mine: { kind: "idle" as const },
          led: [{ id: "crew-1", name: "Crew 1", blocked: [] }],
          supervised: [{ id: "crew-1", name: "Crew 1", members: [] }],
          attention: [],
          orders: [],
        },
      },
      failure: null,
      refreshing: false,
      stale: false,
      expired: false,
    },
  },
};

const crewGroups = (session: ReturnType<typeof holding>) => {
  const view = crewHomeView({
    session,
    monitor: crewRead,
    surface: "web",
    now: new Date("2026-12-22T15:00:00.000Z"),
  });
  return view.state === "ready" ? view.groups.map(({ kind }) => kind) : null;
};
const offered = (session: ReturnType<typeof holding>) => ({
  performance: siteHomeScope(session, "person", reads)?.duty ?? null,
  shortages: mayReadShortages(session),
  crew: crewGroups(session),
});

it("offers each role its own part of Home, never another's", () => {
  const cases: [Role, ReturnType<typeof offered>][] = [
    ["Manager", { performance: "manager", shortages: false, crew: null }],
    ["Viewer", { performance: "viewer", shortages: false, crew: null }],
    ["Storekeeper", { performance: null, shortages: true, crew: null }],
    [
      "Supervisor",
      { performance: null, shortages: false, crew: ["crew", "attention"] },
    ],
    [
      "Team lead",
      { performance: null, shortages: false, crew: ["my_work", "blocked"] },
    ],
  ];
  for (const [role, expected] of cases)
    assert.deepEqual(offered(holding(role)), expected, role);
});

it("offers every part to someone who holds the roles, at that site alone", () => {
  const all = holding("Storekeeper", "Manager", "Supervisor");
  assert.deepEqual(offered(all), {
    performance: "manager",
    shortages: true,
    crew: ["crew", "attention"],
  });
  const away = {
    ...all,
    currentSiteCode: "T01",
    rolesAt: { ...all.rolesAt, T01: [] },
  };
  assert.deepEqual(offered(away), {
    performance: null,
    shortages: false,
    crew: null,
  });
});

it("shows no crew from one site at another, even with the role there", () => {
  const both = holding("Supervisor");
  const away = {
    ...both,
    currentSiteCode: "T01",
    rolesAt: { ...both.rolesAt, T01: ["Supervisor" as const] },
  };
  assert.equal(crewGroups(away), null);
});
