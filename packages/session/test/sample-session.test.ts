import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  currentRole,
  currentSite,
  sampleSession,
  withRole,
} from "../src/sample-session.ts";

describe("sample session", () => {
  it("is Dana Reyes, Supervisor at Dallas Plant 02", () => {
    assert.equal(sampleSession.person.initials, "DR");
    assert.deepEqual(currentSite(sampleSession), {
      code: "D02",
      name: "Dallas Plant 02",
    });
    assert.equal(currentRole(sampleSession), "Supervisor");
  });

  it("changes only the current site's role", () => {
    const tech = withRole(sampleSession, "Technician");
    assert.equal(currentRole(tech), "Technician");
    assert.equal(tech.roleAt.T01, "Supervisor");
    assert.equal(currentRole(sampleSession), "Supervisor");
  });
});
