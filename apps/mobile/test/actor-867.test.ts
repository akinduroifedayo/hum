import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sampleSession } from "@hum/session";
import { actorOf } from "../src/actor.ts";
import { accountLine } from "../src/shell/sheet.ts";

const person = { id: "p-1", name: "Gus Guest" };
/** A contractor guest: no role at their one site (#176). */
const guest = {
  ...sampleSession,
  companyRole: null,
  rolesAt: { [sampleSession.currentSiteCode]: [] },
  guest: { ends_on: "2026-12-31" },
};

describe("a contractor guest's signed-in shell (#867)", () => {
  it("names the guest as the actor with no role, without throwing", () => {
    assert.deepEqual(actorOf(guest, person), { ...person, role: null });
  });

  it("names a staff member with the role shown at the open site", () => {
    assert.deepEqual(actorOf(sampleSession, person), {
      ...person,
      role: "Supervisor",
    });
  });

  it("gives the guest an account line in the site sheet, without throwing", () => {
    assert.equal(accountLine(guest), "Guest · Dallas Plant 02");
  });
});
