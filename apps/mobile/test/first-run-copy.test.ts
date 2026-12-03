import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firstRun } from "../src/auth/copy.ts";

describe("first-run copy", () => {
  it("names a currency in words, then its code", () => {
    assert.equal(firstRun.currencyValue("USD"), "US dollar (USD)");
    assert.equal(firstRun.currencyValue("EUR"), "Euro (EUR)");
  });

  it("shows a code it has no name for as the code alone", () => {
    assert.equal(firstRun.currencyValue("ZZZ"), "ZZZ");
    assert.equal(firstRun.currencyValue("not a code"), "not a code");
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
});
