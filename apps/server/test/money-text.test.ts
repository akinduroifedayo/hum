import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { namesMoney, withoutMoney } from "../src/money-text.ts";

describe("typed text without its figures or money", () => {
  for (const [typed, kept] of [
    ["Belt replaced 420", "Belt replaced"],
    ["belt was 420", "belt"],
    ["Belt set us back 420", "Belt set us back"],
    ["Belt replaced @ 45", "Belt replaced"],
    ["Belt replaced @45 each", null],
    ["belt 1.2k", "belt"],
    ["Belt 420 plus VAT", null],
    ["Belt total 420", null],
    ["four hundred and twenty for the belt", null],
    ["Bearing 6208", "Bearing"],
    ["Drive belt B-52, 85 USD", "Drive belt"],
    ["Bolts torqued to 45 Nm, gap set to 0.25 mm", "Bolts torqued, gap set"],
    ["Belt replaced for about 420", "Belt replaced"],
    ["420 for the belt", "the belt"],
    ["2 × Shaft seal", "Shaft seal"],
    ["Belt replaced ٤٢٠", "Belt replaced"],
    ["Belt replaced ४२०", "Belt replaced"],
    ["Belt replaced ４２０", "Belt replaced"],
    ["Belt replaced ④½²", "Belt replaced"],
    ["Belt replaced 420 kr", null],
    ["Belt replaced RON 420", null],
    ["replaced belt, $420", "replaced belt"],
    ["Replaced belt for $420", null],
    ["Belt replaced. Vendor paid four hundred", "Belt replaced"],
    ["Belt replaced, 1 200,50 €", "Belt replaced"],
    ["Correa cambiada, costó cuatrocientos", "Correa cambiada"],
    ["Riemen ersetzt, vierhundert", "Riemen ersetzt"],
    ["Pasek wymieniony, 420 zł", "Pasek wymieniony"],
    ["Replaced with 2 new belts", "Replaced with new belts"],
    ["Fitted 2 to 3 shims @ 0.5 mm", "Fitted shims"],
    ["Oil at 80 °C, 3/4 in, hose split", "Oil, hose split"],
    ["Bearing no. 6208 worn in", "Bearing worn in"],
    ["belt,420", "belt"],
    ["Guide 45 x420 bent", "Guide bent"],
    ["6208", null],
    ["  ", null],
  ] as const)
    it(`${JSON.stringify(typed)} is sent as ${JSON.stringify(kept)}`, () => {
      assert.equal(withoutMoney(typed), kept);
    });

  it("leaves words without either alone", () => {
    const typed = "V-belt worn; pulley (drive end) out of line.";
    assert.equal(withoutMoney(typed), typed);
  });

  it("turns a control character into a break, so its escape sends no digit", () => {
    assert.doesNotMatch(
      JSON.stringify(withoutMoney("Worn\u0001belt")),
      /\p{N}/u,
    );
  });

  it("knows an answer that names money, in figures or in words", () => {
    for (const answer of [
      "The belt was replaced for 420 USD.",
      "It cost a lot each time.",
      "About four hundred in all.",
    ])
      assert.ok(namesMoney(answer), answer);
    for (const answer of [
      "Worn belt all three times; the fixes took 40, 45 and 50 min.",
      "Worn belt each time, three times in total.",
    ])
      assert.ok(!namesMoney(answer), answer);
  });
});
