import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRole, permissions } from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import { createApp } from "../src/app.ts";
import { ROUTE_RULES } from "../src/permissions.ts";

type Services = NonNullable<Parameters<typeof createApp>[0]["services"]>;

const unused = {} as never;

/**
 * Every service the app takes, the optional ones too: the app leaves out the
 * routes of a service it isn't given, and a route left out is one this file
 * can't check. `Record` over the keys makes typecheck fail on a new service
 * missing here.
 */
const everyService: Record<keyof Services, never> = {
  auth: unused,
  sync: unused,
  sites: unused,
  locations: unused,
  people: unused,
  assetTypes: unused,
  assets: unused,
  parts: unused,
  partMovements: unused,
  serialSpareInspection: unused,
  vendors: unused,
  purchasing: unused,
  openingBalances: unused,
  partTransfers: unused,
  meters: unused,
  pms: unused,
  routes: unused,
  audit: unused,
  labels: unused,
  conflicts: unused,
  ai: unused,
  flags: unused,
  workOrders: unused,
  media: unused,
  documents: unused,
  requests: unused,
  comments: unused,
  requestSuggestions: unused,
  weekDrafts: unused,
  weekPms: unused,
  pmCompliance: unused,
  pmDrafts: unused,
  pmIntervalProposals: unused,
  aiAcceptance: unused,
  labour: unused,
  timeSheetExports: unused,
  nameplate: unused,
  closeOutDrafts: unused,
  notifications: unused,
  notificationSettings: unused,
  deliveryLog: unused,
  mailSetup: unused,
  push: unused,
  agents: unused,
  agentProposals: unused,
};

/** Writes that need no role, each by name with the rule that allows it. */
const WRITES_WITHOUT_A_ROLE = new Set([
  // Anyone reports by the label's link, and follows that one request by its
  // own link: its photos and its email updates (Roles rule 7).
  "POST /api/public/requests",
  "PUT /api/public/requests/:token/photos/:id/parts/:index",
  "POST /api/public/requests/:token/stop-emails",
  // Each person's own read marks, choices and phone (Notifications rules 1,
  // 4 and 11: read marks are not changes to a record).
  "POST /api/notifications/read",
  "PUT /api/notification-settings",
  "POST /api/push/device",
  "DELETE /api/push/device",
]);

/** Every route the full app serves, as `METHOD /path`. Building it calls no service. */
function servedRoutes(): string[] {
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: everyService,
  });
  return [
    ...new Set(
      app.routes
        .filter((r) => r.method !== "ALL")
        .map((r) => `${r.method} ${r.path}`),
    ),
  ];
}

describe("every server action has an explicit permission rule (#67)", () => {
  it("lists a rule for each route the app serves", () => {
    const unclassified = servedRoutes().filter((r) => !(r in ROUTE_RULES));
    assert.deepEqual(
      unclassified,
      [],
      "add each route to ROUTE_RULES in src/permissions.ts",
    );
  });

  it("lists no rule for a route that no longer exists", () => {
    const served = new Set(servedRoutes());
    assert.deepEqual(
      Object.keys(ROUTE_RULES).filter((r) => !served.has(r)),
      [],
    );
  });

  it("names a row of the role table for each action rule", () => {
    for (const [route, rule] of Object.entries(ROUTE_RULES)) {
      if (rule.kind === "action")
        assert.ok(rule.action in permissions, `${route}: ${rule.action}`);
      if (rule.kind === "anyOf")
        for (const action of rule.actions)
          assert.ok(action in permissions, `${route}: ${action}`);
      if (rule.kind === "roles")
        for (const role of rule.roles)
          assert.ok(isRole(role), `${route}: ${role}`);
    }
  });

  it("keeps every change that writes records behind a role, never a public or identity rule", () => {
    for (const [route, rule] of Object.entries(ROUTE_RULES)) {
      if (rule.kind !== "public" && rule.kind !== "identity") continue;
      const [method, path] = route.split(" ");
      const exempt =
        method === "GET" ||
        path === "/api/setup" ||
        path?.startsWith("/api/auth/") ||
        path === "/api/links/:token" ||
        WRITES_WITHOUT_A_ROLE.has(route) ||
        // A read sent as POST (#177, #304). It writes nothing the caller
        // asks for: before reading it finishes Review choices whose undo
        // window has passed (Conflict Inbox "Undo"; the server timer does the
        // same, and the reviewer already made the choice), and it refreshes
        // the session's last-seen time as every signed-in route does.
        route === "POST /api/sync/pull" ||
        // Writes nothing itself: each tool call is its own /api call (#574).
        route === "POST /api/mcp";
      assert.ok(exempt, `${route} writes with no role rule`);
    }
  });

  it("has each table a device may write name a role table row, not just membership", () => {
    for (const entry of SYNC_REGISTRY) {
      if (entry.ops.length === 0) continue;
      assert.ok(
        "needs" in entry &&
          (typeof entry.needs === "string" ? [entry.needs] : entry.needs).every(
            (action) => action in permissions,
          ),
        `${entry.table} syncs writes with no role rule`,
      );
    }
  });
});
