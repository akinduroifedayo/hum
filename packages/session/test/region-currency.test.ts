import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currencyForLocale, currencyLabel } from "../src/region-currency.ts";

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

describe("currency label", () => {
  it("names a currency in sentence case, then its code", () => {
    assert.equal(currencyLabel("USD", "en-US"), "US dollar (USD)");
    assert.equal(currencyLabel("EUR", "en"), "Euro (EUR)");
  });

  it("keeps proper names and lowercases the unit when Intl uses title case", (t) => {
    for (const [code, titleCase, expected] of [
      ["USD", "US Dollar", "US dollar (USD)"],
      ["CAD", "Canadian Dollar", "Canadian dollar (CAD)"],
      ["MXN", "Mexican Peso", "Mexican peso (MXN)"],
      ["HKD", "Hong Kong Dollar", "Hong Kong dollar (HKD)"],
      ["EUR", "Euro", "Euro (EUR)"],
      ["AFN", "Afghan Afghani", "Afghan Afghani (AFN)"],
      ["TRY", "Turkish Lira", "Turkish lira (TRY)"],
      [
        "BAM",
        "Bosnia-Herzegovina Convertible Mark",
        "Bosnia-Herzegovina convertible mark (BAM)",
      ],
      ["ILS", "Israeli New Shekel", "Israeli new shekel (ILS)"],
      ["PGK", "Papua New Guinean Kina", "Papua New Guinean kina (PGK)"],
      ["XOF", "West African CFA Franc", "West African CFA franc (XOF)"],
      ["TTD", "Trinidad & Tobago Dollar", "Trinidad & Tobago dollar (TTD)"],
    ] as const) {
      const format = t.mock.method(
        Intl.NumberFormat.prototype,
        "formatToParts",
        () => [{ type: "currency", value: titleCase }],
      );
      try {
        assert.equal(currencyLabel(code, "en"), expected);
      } finally {
        format.mock.restore();
      }
    }
  });

  it("keeps the case of names already in CLDR form and of other languages", (t) => {
    for (const [code, locale, given, expected] of [
      ["HKD", "en", "Hong Kong dollar", "Hong Kong dollar (HKD)"],
      ["USD", "de", "US-Dollar", "US-Dollar (USD)"],
      ["GBP", "de", "Britisches Pfund", "Britisches Pfund (GBP)"],
    ] as const) {
      const format = t.mock.method(
        Intl.NumberFormat.prototype,
        "formatToParts",
        () => [{ type: "currency", value: given }],
      );
      try {
        assert.equal(currencyLabel(code, locale), expected);
      } finally {
        format.mock.restore();
      }
    }
  });

  it("keeps representative singular names from this engine", () => {
    assert.equal(currencyLabel("AFN", "en"), "Afghan Afghani (AFN)");
    assert.equal(currencyLabel("TRY", "en"), "Turkish lira (TRY)");
    assert.equal(currencyLabel("HKD", "en"), "Hong Kong dollar (HKD)");
  });

  it("shows a code it has no name for as the code alone", () => {
    assert.equal(currencyLabel("ZZZ", "en"), "ZZZ");
    assert.equal(currencyLabel("not a code", "en"), "not a code");
  });
});
