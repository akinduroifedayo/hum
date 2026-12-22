import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Role, sampleSession, withRole } from "@hum/session";
import {
  createSiteHome,
  type SiteHomeReads,
  siteHomeScope,
} from "@hum/session/site-home";
import type { SiteMeasure } from "@hum/session/site-performance";
import { siteVisitKey, startSiteVisit } from "../src/home/site-visit.ts";
import { createHomeVisit, type HomeVisit } from "../src/home/useHome.ts";

const failed = async () => ({ kind: "failed" }) as const;
const settled = () => new Promise((resolve) => setImmediate(resolve));

function mount(
  visit: HomeVisit,
  role: Role = "Manager",
  person = "person",
  over: Partial<SiteHomeReads> = {},
) {
  const asked: SiteMeasure[] = [];
  const session = withRole(sampleSession, role);
  const store = createSiteHome();
  const leave = startSiteVisit({
    store,
    scope: siteHomeScope(session, person, {
      performance: failed,
      approvals: failed,
      breakdown: async (measure) => {
        asked.push(measure);
        return { kind: "failed" };
      },
      ...over,
    }),
    key: siteVisitKey(session, person),
    visit,
  });
  return { store, leave, asked };
}

describe("whose answers a screen may keep", () => {
  const holding = (...roles: Role[]) =>
    siteVisitKey(
      {
        ...sampleSession,
        rolesAt: {
          ...sampleSession.rolesAt,
          [sampleSession.currentSiteCode]: roles,
        },
      },
      "person",
    );

  it("changes when a role at the same site goes, not when roles are listed in another order", () => {
    const both = holding("Manager", "Planner");
    assert.equal(holding("Planner", "Manager"), both);
    assert.notEqual(holding("Planner"), both);
  });
});

describe("the breakdown left open on Home", () => {
  it("opens again, read afresh, when Home comes back from a job", async () => {
    const visit = createHomeVisit();
    const first = mount(visit);
    await first.store.openBreakdown("cost");
    first.leave();
    assert.equal(first.store.state().breakdown, null);

    const second = mount(visit);
    await settled();
    assert.equal(second.store.state().breakdown?.measure, "cost");
    assert.deepEqual(second.asked, ["cost"]);
  });

  it("stays closed once the person closes it", async () => {
    const visit = createHomeVisit();
    const first = mount(visit);
    await first.store.openBreakdown("cost");
    first.store.closeBreakdown();
    first.leave();
    assert.equal(mount(visit).store.state().breakdown, null);
  });

  it("is forgotten under another role or person, even after changing back", async () => {
    for (const [role, person] of [
      ["Viewer", "person"],
      ["Manager", "someone else"],
    ] as const) {
      const visit = createHomeVisit();
      const first = mount(visit);
      await first.store.openBreakdown("cost");
      first.leave();
      const other = mount(visit, role, person);
      await settled();
      assert.equal(other.store.state().breakdown, null);
      assert.deepEqual(other.asked, []);
      other.leave();
      assert.equal(mount(visit).store.state().breakdown, null);
    }
  });

  it("is forgotten when the server refuses it", async () => {
    const visit = createHomeVisit();
    const { store, leave } = mount(visit, "Manager", "person", {
      breakdown: async () => ({ kind: "lost" }),
    });
    await store.openBreakdown("cost");
    leave();
    assert.equal(visit.breakdown, null);
  });
});
