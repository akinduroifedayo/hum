import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  currentRole,
  currentSite,
  mayHere,
  sampleSession,
  withRole,
} from "../src/sample-session.ts";

describe("sample session", () => {
  it("is Dana Reyes, Supervisor at Dallas Plant 02", () => {
    assert.equal(sampleSession.person.initials, "DR");
    const site = currentSite(sampleSession);
    assert.equal(site.code, "D02");
    assert.equal(site.name, "Dallas Plant 02");
    assert.equal(currentRole(sampleSession), "Supervisor");
  });

  it("changes only the current site's role", () => {
    const tech = withRole(sampleSession, "Technician");
    assert.equal(currentRole(tech), "Technician");
    assert.deepEqual(tech.rolesAt.T01, ["Supervisor"]);
    assert.equal(currentRole(sampleSession), "Supervisor");
  });

  it("allows what any role held at the open site allows, and company-only rows only by the company role", () => {
    const viewerPlanner = {
      ...sampleSession,
      rolesAt: { D02: ["Viewer", "Planner"], T01: ["Viewer"] },
    } as const;
    assert.equal(mayHere(viewerPlanner, "editAssetsAndLocations"), true);
    assert.equal(
      mayHere(
        { ...viewerPlanner, currentSiteCode: "T01" },
        "editAssetsAndLocations",
      ),
      false,
    );
    assert.equal(mayHere(viewerPlanner, "readSiteRecords"), true);
    const siteManager = {
      ...sampleSession,
      rolesAt: { D02: ["Manager"] },
    } as const;
    assert.equal(mayHere(siteManager, "editAssetTypes"), false);
    assert.equal(
      mayHere({ ...siteManager, companyRole: "Manager" }, "editAssetTypes"),
      true,
    );
  });
});
