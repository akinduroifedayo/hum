import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  currencyOptions,
  currencyText,
  plainZoneLabel,
  resolveTimeZone,
  siteChoices,
  timeZoneLabel,
  timeZoneOptions,
  usableLocale,
} from "../src/site-fields.ts";

const january = new Date("2026-01-15T12:00:00Z");

describe("time zone choices", () => {
  const options = timeZoneOptions(
    ["America/Chicago", "America/Edmonton", "Europe/London", "UTC"],
    "en-US",
    january,
  );

  it("leads with plain words, the IANA name and offset after", () => {
    const chicago = options.find((o) => o.id === "America/Chicago");
    assert.deepEqual(chicago, {
      id: "America/Chicago",
      label: "Central Time (Chicago)",
      detail: "America/Chicago · UTC-06:00",
    });
    assert.equal(
      timeZoneLabel("America/Edmonton", options),
      "Mountain Time (Edmonton)",
    );
  });

  it("sorts by label", () => {
    const labels = options.map((o) => o.label);
    assert.deepEqual(
      labels,
      [...labels].sort((a, b) => a.localeCompare(b)),
    );
  });

  it("finds the zone a person typed or picked, by label or IANA name", () => {
    assert.equal(
      resolveTimeZone("central time (chicago)", options),
      "America/Chicago",
    );
    assert.equal(resolveTimeZone(" Europe/London ", options), "Europe/London");
    assert.equal(resolveTimeZone("Chicago", options), null);
    assert.equal(resolveTimeZone("", options), null);
  });

  it("keeps every label unique, so a label always names one zone", () => {
    const all = timeZoneOptions(Intl.supportedValuesOf("timeZone"), "en-US");
    assert.equal(new Set(all.map((o) => o.label)).size, all.length);
  });
});

describe("currency choices", () => {
  it("names the currency in words, in sentence case, then its code", () => {
    assert.deepEqual(currencyOptions(["USD", "EUR"], "en-US"), [
      { code: "USD", label: "US dollar (USD)" },
      { code: "EUR", label: "Euro (EUR)" },
    ]);
  });
});

describe("locale", () => {
  it("falls back to English for a tag Intl refuses", () => {
    assert.equal(usableLocale("en-GB"), "en-GB");
    assert.equal(usableLocale("not a locale!"), "en");
  });
});

describe("site form choices", () => {
  it("keeps a starting zone or currency Intl doesn't list", () => {
    const choices = siteChoices("en-US", { timeZone: "UTC", currency: "XTS" });
    assert.ok(choices.timeZones.some((o) => o.id === "UTC"));
    assert.ok(choices.timeZones.some((o) => o.id === "America/Chicago"));
    assert.equal(choices.currencies[0]?.code, "XTS");
    assert.ok(choices.currencies.some((c) => c.code === "USD"));
  });
});

describe("currency text", () => {
  it("leads with the code, then the name in sentence case", () => {
    assert.equal(currencyText("USD", "en-US"), "USD — US dollar");
    assert.equal(currencyText("CAD", "en-US"), "CAD — Canadian dollar");
  });

  it("is the bare code when there is no name for it", () => {
    assert.equal(currencyText("XQQ", "en-US"), "XQQ");
  });
});

describe("plain time zone words", () => {
  it("puts the city after the generic name, dropping a region the engine adds", () => {
    assert.equal(
      plainZoneLabel("Mountain Time (Canada)", "America/Edmonton"),
      "Mountain Time (Edmonton)",
    );
    assert.equal(
      plainZoneLabel("Central Time", "America/Chicago"),
      "Central Time (Chicago)",
    );
    assert.equal(
      plainZoneLabel("Coordinated Universal Time", "UTC"),
      "Coordinated Universal Time",
    );
  });
});
