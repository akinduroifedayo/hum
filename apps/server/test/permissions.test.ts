import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRole, permissions } from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import { createApp } from "../src/app.ts";
import { ROUTE_RULES } from "../src/permissions.ts";

/** Every route the full app serves, as `METHOD /path`. Building it calls no service. */
function servedRoutes(): string[] {
  const unused = {} as never;
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      auth: unused,
      sync: unused,
      sites: unused,
      locations: unused,
      people: unused,
      agents: unused,
      assetTypes: unused,
      assets: unused,
      audit: unused,
      labels: unused,
      conflicts: unused,
      comments: unused,
      ai: unused,
      flags: unused,
      workOrders: unused,
      agentProposals: unused,
      pms: unused,
      routes: unused,
      media: unused,
      documents: unused,
      requestSuggestions: unused,
      weekDrafts: unused,
      labour: unused,
      timeSheetExports: unused,
    },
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
