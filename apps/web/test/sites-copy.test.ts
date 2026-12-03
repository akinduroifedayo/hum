import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { siteFieldMessage, sitesCopy } from "../src/sites-copy.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function")
    return [
      (value as (...args: unknown[]) => string)("Northfield Foods", "Dallas"),
    ];
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

const all = [
  ...strings(sitesCopy),
  sitesCopy.organisationSites("Northfield Foods", 5),
  sitesCopy.chooseBody(5, "Northfield Foods"),
  siteFieldMessage({ field: "code", problem: "bad_code" }),
  siteFieldMessage({ field: "code", taken: { code: "T01", by: null } }),
];

describe("sites copy", () => {
  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms(all);
  });

  it("uses typographic apostrophes and quotes in every line", () => {
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
    assert.equal(sitesCopy.noSiteMatches("Tulsa"), "No results for “Tulsa”");
  });

  it("uses DESIGN.md's words for every line it defines", () => {
    const verbatim = [
      sitesCopy.findSite,
      sitesCopy.manageSites,
      sitesCopy.current,
      sitesCopy.newSite,
      sitesCopy.editSite,
      sitesCopy.onlySiteTitle("Dallas Plant 02"),
      sitesCopy.onlySiteBody,
      sitesCopy.adminFooter.replace("’", "'"),
      `${sitesCopy.offlineTitle} ${sitesCopy.offlineBody}`,
      sitesCopy.codeTaken("T01", "Tulsa Plant 01"),
      sitesCopy.chooseTitle,
      sitesCopy.chooseBody(5, "Northfield Foods"),
      sitesCopy.lastOpened,
      sitesCopy.refusedTitle,
      `${sitesCopy.columns.code} | ${sitesCopy.columns.name} | ${sitesCopy.columns.timeZone} | ${sitesCopy.columns.currency}`,
    ];
    for (const text of verbatim)
      assert.ok(designMd.includes(text), `"${text}" is not in DESIGN.md`);
    assert.ok(
      designMd.includes(
        "Your roles at <Site> no longer let you <action>. Nothing was changed. This screen now shows what you can do.",
      ),
    );
    assert.equal(
      sitesCopy.refusedBody("Tulsa Plant 01", sitesCopy.refusedEdit),
      "Your roles at Tulsa Plant 01 no longer let you edit this site. Nothing was changed. This screen now shows what you can do.",
    );
    assert.equal(
      sitesCopy.refusedBody("Dallas Plant 02", sitesCopy.refusedCreate),
      "Your roles at Dallas Plant 02 no longer let you add sites. Nothing was changed. This screen now shows what you can do.",
    );
  });

  it("names the site that has a taken code, or says another site has it", () => {
    assert.equal(
      siteFieldMessage({
        field: "code",
        taken: { code: "T01", by: "Tulsa Plant 01" },
      }),
      "T01 is already used by Tulsa Plant 01. Choose another code.",
    );
    assert.equal(
      siteFieldMessage({ field: "code", taken: { code: "T01", by: null } }),
      "T01 is already used by another site. Choose another code.",
    );
  });

  it("puts a message under every site field problem", () => {
    assert.equal(
      siteFieldMessage({ field: "name", problem: "blank" }),
      "Enter the site name.",
    );
    assert.equal(
      siteFieldMessage({ field: "time_zone", problem: "bad_time_zone" }),
      "Choose a time zone from the list.",
    );
    assert.equal(
      siteFieldMessage({ field: "currency", problem: "bad_currency" }),
      "Choose a currency.",
    );
  });
});
