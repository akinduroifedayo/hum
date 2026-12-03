import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Role, SetupField, SetupProblem } from "@hum/session";
import { authCopy, joinHelp, setupProblemMessage } from "../src/auth-copy.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

const fieldProblems: Array<[SetupField, SetupProblem]> = [
  ["organisation.name", "blank"],
  ["organisation.name", "too_long"],
  ["organisation.units", "bad_units"],
  ["admin.name", "blank"],
  ["admin.email", "blank"],
  ["admin.email", "bad_email"],
  ["admin.password", "blank"],
  ["admin.password", "password_too_short"],
  ["admin.password", "password_too_long"],
  ["admin.password", "password_leaked"],
  ["site.name", "blank"],
  ["site.code", "blank"],
  ["site.code", "bad_code"],
  ["site.time_zone", "blank"],
  ["site.time_zone", "bad_time_zone"],
  ["site.currency", "blank"],
  ["site.currency", "bad_currency"],
];

function allCopy(): string[] {
  return Object.values(authCopy).flatMap((v) =>
    typeof v === "function"
      ? [(v as (...args: unknown[]) => string)("Northfield Foods", "Dallas")]
      : typeof v === "string"
        ? [v]
        : [...v],
  );
}

describe("sign-in copy", () => {
  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms([
      ...allCopy(),
      ...fieldProblems.map(([f, p]) => setupProblemMessage(f, p) ?? ""),
    ]);
  });

  it("uses typographic apostrophes in every line", () => {
    for (const line of [
      ...allCopy(),
      ...fieldProblems.map(([f, p]) => setupProblemMessage(f, p) ?? ""),
    ])
      assert.doesNotMatch(line, /'/, line);
  });

  it("uses DESIGN.md's words for every line it defines", () => {
    const verbatim = [
      authCopy.signInTo("Hum"),
      authCopy.signInTo("Northfield Foods"),
      authCopy.signInHelp,
      authCopy.signedOutHelp,
      authCopy.sessionEndedTitle,
      authCopy.differentEmail,
      authCopy.newToHum,
      authCopy.forgotLink,
      authCopy.showPassword,
      authCopy.signingIn,
      authCopy.wrongDetails,
      authCopy.pausedTitle,
      authCopy.pausedBody,
      authCopy.noConnectionBody,
      authCopy.forgotTitle,
      authCopy.forgotBody,
      authCopy.backToSignIn,
      authCopy.forgotNote,
      ...authCopy.setupTitles,
      authCopy.organisationName,
      authCopy.organisationHelp,
      `${authCopy.us} | ${authCopy.metric}`,
      authCopy.unitsHelp,
      authCopy.newPasswordHelp,
      authCopy.createOrganisation,
      authCopy.creating("Northfield Foods"),
      authCopy.setUp("Northfield Foods", "Dallas Plant 02"),
      setupProblemMessage("admin.password", "password_leaked") ?? "",
      authCopy.joinTitle("Northfield Foods"),
      authCopy.yourName,
      authCopy.setPasswordAndJoin,
      authCopy.notInvitee("Marcus"),
      authCopy.inviteBrokenTitle,
      authCopy.inviteBrokenBody,
      authCopy.goToSignIn,
      authCopy.resetTitle,
      authCopy.resetHelp,
      authCopy.newPassword,
      authCopy.savePasswordAndSignIn,
      authCopy.notResetHolder("Dana"),
      authCopy.resetBrokenTitle,
      authCopy.resetBrokenBody,
    ];
    for (const text of verbatim) {
      assert.ok(designMd.includes(text), `"${text}" is not in DESIGN.md`);
    }
  });

  it("starts the short code help with DESIGN.md's site form helper", () => {
    const helper = "Shown on the site badge in the dock";
    assert.ok(designMd.includes(`helper \`${helper}\``));
    assert.ok(authCopy.shortCodeHelp.startsWith(`${helper}. `));
  });

  it("uses the product lead's session-ended line", () => {
    assert.equal(
      authCopy.sessionEndedHelp("Northfield Foods"),
      "This device hasn’t connected to Hum for 30 days. Sign in to Northfield Foods again to carry on.",
    );
    assert.equal(authCopy.notYou("Dana"), "Not Dana?");
  });

  it("opens step 2 with the phone's intro line, naming the new organisation", () => {
    assert.equal(
      authCopy.adminIntro("Northfield Foods"),
      "You’ll be the first Admin of Northfield Foods. You can invite everyone else later.",
    );
  });

  it("labels the admin login with the phones' terms", () => {
    assert.deepEqual(
      [authCopy.name, authCopy.email, authCopy.password],
      ["Name", "Email", "Password"],
    );
  });

  it("puts a message under every first-run field problem", () => {
    for (const [field, problem] of fieldProblems) {
      assert.ok(
        setupProblemMessage(field, problem),
        `${field} ${problem} has no message`,
      );
    }
    assert.equal(setupProblemMessage("device_id", "bad_device_id"), null);
  });

  it("says who added an invitee, as what and where, or just what to do", () => {
    const site = (roles: Role[]) => ({ name: "Dallas Plant 02", roles });
    assert.equal(
      joinHelp({ added_by: "Dana Reyes", first_site: site(["Technician"]) }),
      "Dana Reyes added you as a Technician at Dallas Plant 02. Set a password to finish.",
    );
    assert.equal(
      joinHelp({
        added_by: "Dana Reyes",
        first_site: site(["Admin", "Planner", "Viewer"]),
      }),
      "Dana Reyes added you as an Admin, Planner and Viewer at Dallas Plant 02. Set a password to finish.",
    );
    assert.equal(
      joinHelp({
        added_by: "Dana Reyes",
        first_site: site(["Team lead", "Technician"]),
      }),
      "Dana Reyes added you as a Team lead and Technician at Dallas Plant 02. Set a password to finish.",
    );
    for (const missing of [
      { added_by: null, first_site: site(["Technician"]) },
      { added_by: "Dana Reyes", first_site: null },
      { added_by: "Dana Reyes", first_site: site([]) },
    ])
      assert.equal(joinHelp(missing), "Set a password to finish.");
  });
});
