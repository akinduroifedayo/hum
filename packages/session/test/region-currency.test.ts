import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currencyForLocale } from "../src/region-currency.ts";

describe("currency from a locale", () => {
  it("reads the region of a locale tag", () => {
    assert.equal(currencyForLocale("en-US"), "USD");
    assert.equal(currencyForLocale("en_GB"), "GBP");
    assert.equal(currencyForLocale("de-DE"), "EUR");
    assert.equal(currencyForLocale("yo-NG"), "NGN");
    assert.equal(currencyForLocale("zh-Hans-CN"), "CNY");
    assert.equal(currencyForLocale("es-MX-u-ca-gregory"), "MXN");
  });

  it("has no answer for a locale with no region", () => {
    assert.equal(currencyForLocale("en"), undefined);
    assert.equal(currencyForLocale("zh-Hans"), undefined);
  });

  it("every currency it names is one Intl knows", () => {
    const known = new Set(Intl.supportedValuesOf("currency"));
    for (const region of ["US", "GB", "NG", "JP", "CA", "AU", "IN", "BR"])
      assert.ok(known.has(currencyForLocale(`en-${region}`) ?? ""), region);
  });
});
