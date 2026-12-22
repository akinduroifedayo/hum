import assert from "node:assert/strict";
import { it } from "node:test";
import { mayReadShortages, type Role, sampleSession } from "../src/index.ts";
import { siteHomeScope } from "../src/site-home.ts";

const failed = async () => ({ kind: "failed" }) as const;
const reads = { performance: failed, breakdown: failed, approvals: failed };

const holding = (...held: Role[]) => ({
  ...sampleSession,
  rolesAt: { ...sampleSession.rolesAt, [sampleSession.currentSiteCode]: held },
});
const offered = (session: ReturnType<typeof holding>) => ({
  performance: siteHomeScope(session, "person", reads)?.duty ?? null,
  shortages: mayReadShortages(session),
});

it("offers performance to a Manager or Viewer and shortages to a Storekeeper, never each other's", () => {
  assert.deepEqual(offered(holding("Manager")), {
    performance: "manager",
    shortages: false,
  });
  assert.deepEqual(offered(holding("Viewer")), {
    performance: "viewer",
    shortages: false,
  });
  assert.deepEqual(offered(holding("Storekeeper")), {
    performance: null,
    shortages: true,
  });
});

it("offers both to someone who holds both roles, at that site alone", () => {
  const both = holding("Storekeeper", "Manager");
  assert.deepEqual(offered(both), { performance: "manager", shortages: true });
  assert.deepEqual(offered({ ...both, currentSiteCode: "T01" }), {
    performance: null,
    shortages: false,
  });
});
