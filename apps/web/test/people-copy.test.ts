import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { peopleCopy, personProblemMessage } from "../src/people-copy.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function")
    return [
      (value as (...args: unknown[]) => string)("Owen", "Dallas Plant 02"),
    ];
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

const problems = [
  personProblemMessage("name", "blank"),
  personProblemMessage("email", "blank"),
  personProblemMessage("email", "bad_email"),
  personProblemMessage("name", "too_long"),
  personProblemMessage("roles", "no_role"),
  personProblemMessage("roles", "bad_role"),
  personProblemMessage("sites", "duplicate_site"),
];

const all = [...strings(peopleCopy), ...problems];

describe("people copy", () => {
  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms(all);
  });

  it("uses typographic apostrophes and quotes in every line", () => {
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
  });

  it("puts a message under every add form problem", () => {
    for (const message of problems) assert.notEqual(message, "");
    assert.equal(
      personProblemMessage("email", "bad_email"),
      "Enter a full email address, with an @.",
    );
  });

  it("uses DESIGN.md's words for every line it defines", () => {
    const plain = (text: string) => text.replaceAll("’", "'");
    const verbatim = [
      peopleCopy.peopleAndRoles,
      peopleCopy.addPerson,
      peopleCopy.companyRole,
      peopleCopy.rolesBySite,
      peopleCopy.giveAnotherSite,
      peopleCopy.signInAndAccess,
      peopleCopy.endAccess,
      peopleCopy.keepAccess,
      peopleCopy.copyInviteLink,
      peopleCopy.addAnother,
      peopleCopy.copyNewInviteLink,
      peopleCopy.newInviteHelp,
      peopleCopy.restoredWithAccess,
      peopleCopy.restoreAccess,
      peopleCopy.copied,
      peopleCopy.refusedTitle,
      peopleCopy.linkExpired,
      peopleCopy.accessStates.invited,
      peopleCopy.accessStates.ended,
      plain(peopleCopy.endTitle("<Name>")),
      plain(peopleCopy.isAdded("<Name>")),
      plain(peopleCopy.takenTitle("<Name>")),
      plain(peopleCopy.alreadyHere("<Name>")),
      plain(peopleCopy.accessEndedOn("<date>")),
      plain(peopleCopy.rolesHad("<first name>")),
      plain(peopleCopy.restoreThem("<first name>")),
      plain(peopleCopy.openPage("<first name>")),
      plain(peopleCopy.changeAfterRestoring("<first name>")),
      plain(peopleCopy.restoreHelp("<First name>", false)),
      plain(peopleCopy.restoreHelp("<First name>", true)),
      plain(peopleCopy.addHelper("<first name>", false)),
      plain(peopleCopy.addHelper("<first name>", true)),
      plain(peopleCopy.sameRoles("<First name>")),
      plain(peopleCopy.inviteExpiredTitle("<First name>", "<date>")),
    ];
    for (const text of verbatim)
      assert.ok(designMd.includes(text), `"${text}" is not in DESIGN.md`);
  });

  it("reads the artboards' sentences with real names", () => {
    assert.equal(
      peopleCopy.endBody("Lena"),
      "Lena is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. Lena’s work and history stay.",
    );
    assert.equal(
      peopleCopy.inviteExpiredBody("Owen"),
      "Owen hasn’t set a password yet. Invite links work once, for 7 days. Copy a new link and send it to Owen yourself. The old link stops working.",
    );
    assert.equal(
      peopleCopy.takenBody("Northfield Foods", "Ruth"),
      "One email is one person at Northfield Foods. Restore Ruth’s access instead of adding a second person. Ruth’s work and history are still here.",
    );
    assert.equal(
      peopleCopy.endedBy("Priya Natarajan", "Ruth"),
      "Priya Natarajan ended it. Ruth’s work orders, readings and history stay in Hum.",
    );
  });
});
