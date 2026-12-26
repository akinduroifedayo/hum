import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type FirstWeekSuggestion,
  firstWeekChoice,
  firstWeekSuggestionText,
  parseFirstWeekSuggestion,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const suggestion: FirstWeekSuggestion = {
  site_id: id(1),
  step: "pms",
  fact: "imported_pms_off",
  total: 12,
  critical: 3,
  critical_assets: 3,
  assets: [
    { id: id(11), code: "BP-1", name: "Boiler" },
    { id: id(12), code: "CH-1", name: "Chiller" },
    { id: id(13), code: "K-2", name: "Compressor" },
  ],
  sources: [
    { kind: "pm", id: id(21), code: "PM-0107" },
    { kind: "pm", id: id(22), code: "PM-0112" },
    { kind: "pm", id: id(23), code: "PM-0118" },
  ],
  written_at: "2026-12-21T06:58:00.000Z",
};

describe("the fact the AI picks for the first week (#1500)", () => {
  const offered = {
    facts: [{ fact: "imported_pms_off" as const, total: 12, critical: 3 }],
  };

  it("takes one it was offered, and none", () => {
    assert.equal(
      firstWeekChoice({ fact: "imported_pms_off" }, offered),
      "imported_pms_off",
    );
    assert.equal(firstWeekChoice({ fact: null }, offered), null);
  });

  it("refuses anything else", () => {
    const fact = "imported_pms_off";
    for (const [why, answer] of Object.entries({
      "nothing sent": null,
      "bare text": fact,
      "a made-up fact": { fact: "boiler_unsafe" },
      "another step's fact": { fact: "assets_unlabelled" },
      "a real fact not offered": { fact: "copied_pms_off" },
      "an inherited name": { fact: "toString" },
      "a list": [{ fact }],
      "its own words": { fact, text: "Isolate the boiler first." },
      "its own count": { fact, total: 40 },
      "a cost": { fact, saving: 12000 },
      "another site": { fact, site_id: id(2) },
    }))
      assert.equal(firstWeekChoice(answer, offered), null, why);
  });
});

describe("the first week suggestion's words (#1500)", () => {
  const text = (change: Partial<FirstWeekSuggestion>) =>
    firstWeekSuggestionText({ ...suggestion, ...change });
  const boiler = suggestion.assets.slice(0, 1);

  it("names the critical assets and says how many more there are", () => {
    assert.equal(
      text({}),
      "12 imported PMs are still switched off, 3 on critical assets: Boiler BP-1, Chiller CH-1 and Compressor K-2. Start there.",
    );
    assert.equal(
      text({ total: 1304, critical: 5, critical_assets: 5 }),
      "1,304 imported PMs are still switched off, 5 on critical assets: Boiler BP-1, Chiller CH-1, Compressor K-2 and 2 more. Start there.",
    );
  });

  it("fits one asset and one record", () => {
    assert.equal(
      text({ critical: 2, critical_assets: 1, assets: boiler }),
      "12 imported PMs are still switched off, 2 on a critical asset: Boiler BP-1. Start there.",
    );
    assert.equal(
      text({
        fact: "copied_pms_off",
        total: 1,
        critical: 1,
        critical_assets: 1,
        assets: boiler,
      }),
      "1 PM from an asset type isn’t switched on yet, and it’s on a critical asset: Boiler BP-1. Start there.",
    );
    assert.equal(
      text({
        fact: "assets_unlabelled",
        total: 412,
        critical: 1,
        critical_assets: 1,
        assets: boiler,
      }),
      "412 assets have no label yet, 1 of them critical: Boiler BP-1. Start there.",
    );
  });
});

describe("reading a first week suggestion (#1500)", () => {
  const parse = (change: Record<string, unknown>) =>
    parseFirstWeekSuggestion({ suggestion: { ...suggestion, ...change } });

  it("reads Hum's answer, and none", () => {
    assert.deepEqual(parse({}), suggestion);
    assert.equal(parseFirstWeekSuggestion({ suggestion: null }), null);
  });

  it("refuses an answer that doesn't add up", () => {
    const [first, ...rest] = suggestion.sources;
    for (const [why, change] of Object.entries({
      "an unknown fact": { fact: "savings" },
      "another step": { step: "labels" },
      "no critical asset": { critical: 0 },
      "more critical than counted": { critical: 13 },
      "a missing asset": { assets: suggestion.assets.slice(1) },
      "a missing source": { sources: rest },
      "another kind of source": {
        sources: [{ ...first, kind: "asset" }, ...rest],
      },
      "no time": { written_at: "soon" },
    }))
      assert.throws(() => parse(change), /is not readable/, why);
    assert.throws(() => parseFirstWeekSuggestion({}), /is not readable/);
  });
});
