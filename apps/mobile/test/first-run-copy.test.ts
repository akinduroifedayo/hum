import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { firstRun } from "../src/auth/copy.ts";
import { siteNamePlaceholder, unitChoices } from "../src/auth/first-run.ts";

const designMd = fs.readFileSync(
  new URL("../../../DESIGN.md", import.meta.url),
  "utf8",
);

describe("first-run copy", () => {
  it("names a currency in words, then its code", () => {
    assert.equal(firstRun.currencyValue("USD"), "US dollar (USD)");
    assert.equal(firstRun.currencyValue("EUR"), "Euro (EUR)");
  });

  it("shows a code it has no name for as the code alone", () => {
    assert.equal(firstRun.currencyValue("ZZZ"), "ZZZ");
    assert.equal(firstRun.currencyValue("not a code"), "not a code");
  });

  it("offers `US | Metric` with DESIGN.md's help line (Foundation rule 12)", () => {
    const segments = unitChoices.map((c) => c.label).join(" | ");
    assert.equal(segments, "US | Metric");
    assert.deepEqual(
      unitChoices.map((c) => c.value),
      ["us", "metric"],
    );
    for (const text of [firstRun.units, segments, firstRun.unitsHelp])
      assert.ok(designMd.includes(text), `"${text}" is not in DESIGN.md`);
  });

  it("opens each step with its intro line, naming the new organisation on step 2", () => {
    const intros = firstRun.steps.map((s) => s.intro("Northfield Foods"));
    assert.equal(
      intros[0],
      "This server is new. Create your organisation, your admin login and your first site.",
    );
    assert.equal(
      intros[1],
      "You’ll be the first Admin of Northfield Foods. You can invite everyone else later.",
    );
    assert.match(intros[2] ?? "", /^A site is one plant or facility/);
  });

  it("drops `For example,` from the site name only in iOS's inline row", () => {
    assert.equal(siteNamePlaceholder("ios"), "Dallas Plant 02");
    assert.equal(
      siteNamePlaceholder("android"),
      "For example, Dallas Plant 02",
    );
    assert.equal(
      firstRun.organisationPlaceholder,
      "For example, Northfield Foods",
    );
  });
});
