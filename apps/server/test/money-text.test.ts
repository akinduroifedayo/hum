import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { namesMoney, withoutMoney } from "../src/money-text.ts";

describe("typed text without its money", () => {
  for (const [typed, kept] of [
    ["replaced belt, $420", "replaced belt"],
    ["Replaced belt for $420", "Replaced belt"],
    ["Belt replaced (cost 420)", "Belt replaced"],
    ["Belt replaced. Vendor paid four hundred", "Belt replaced"],
    ["Belt replaced, four hundred dollars", "Belt replaced"],
    ["Belt replaced, 1 200,50 €", "Belt replaced"],
    ["Belt replaced, EUR 1.200,50", "Belt replaced"],
    ["Belt replaced, 420 usd", "Belt replaced"],
    ["Belt replaced, US$420–500", "Belt replaced"],
    ["Belt replaced, $1.2k", "Belt replaced"],
    ["Belt replaced, ＄４２０", "Belt replaced"],
    ["Belt replaced, 420", "Belt replaced"],
    ["Belt replaced - 1,420", "Belt replaced"],
    ["Belt replaced, 420.00", "Belt replaced"],
    ["Bearing 6208 at 45 each, $90 in all", null],
    ["Correa cambiada, costó 420", "Correa cambiada"],
    ["Courroie changée, coûté 420", "Courroie changée"],
    ["Riemen ersetzt, Kosten 420", "Riemen ersetzt"],
    ["Pasek wymieniony, 420 zł", "Pasek wymieniony"],
    ["Drive belt B-52, 85 USD", "Drive belt"],
    ["Riemen ersetzt 420,-", "Riemen ersetzt"],
    ["$420", null],
    ["  ", null],
  ] as const)
    it(`${JSON.stringify(typed)} is sent as ${JSON.stringify(kept)}`, () => {
      assert.equal(withoutMoney(typed), kept);
    });

  for (const typed of [
    "Bearing 6208 replaced, 2 bolts M8x20 torqued to 45 Nm",
    "Gap set to 0.25 mm, ran at 1,420 rpm",
    "Total failure of the drive; belt C-14 slipped 3 times",
    "Topped up 2 cups of grease and charged 2 kg of R410A",
  ])
    it(`leaves ${JSON.stringify(typed)} alone`, () => {
      assert.equal(withoutMoney(typed), typed);
    });

  it("knows an answer that names money, in figures or in words", () => {
    for (const answer of [
      "The belt was replaced for 420 USD.",
      "It cost four hundred each time.",
      "About four hundred euros in all.",
    ])
      assert.ok(namesMoney(answer), answer);
    for (const answer of [
      "Worn belt all three times; the fixes took 40, 45 and 50 min.",
      "The bearing had worn out twice.",
    ])
      assert.ok(!namesMoney(answer), answer);
  });
});
