import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { displayTitleCap, nativeTitleMaxScale, nativeType } from "@hum/tokens";
import {
  capScale,
  recordTextMaxScale,
  wholeWordScale,
} from "../src/shell/layout.ts";

// #817 DESIGN.md "The Display Title Cap": a Barlow title stops growing at
// 40pt (40sp) when the person raises their text size; every other role keeps
// scaling. HumText maps a role to its style in one place, so the cap lives
// there and a caller's tighter cap still wins.

const humText = (() => {
  const code = readFileSync(
    new URL("../src/shell/ui.tsx", import.meta.url),
    "utf8",
  );
  const start = code.indexOf("export function HumText(");
  return code.slice(start, code.indexOf("\n}\n", start));
})();

describe("capScale (#817)", () => {
  it("takes the tighter of the caller's cap and the role's", () => {
    assert.equal(capScale(2, 40 / 38), 40 / 38);
    assert.equal(capScale(1.2, 40 / 28), 1.2);
  });

  it("keeps whichever cap is there, and none when neither is", () => {
    assert.equal(capScale(undefined, 40 / 26), 40 / 26);
    assert.equal(capScale(1.6, undefined), 1.6);
    assert.equal(capScale(undefined, undefined), undefined);
  });
});

describe("HumText caps Barlow titles at 40 (#817)", () => {
  it("joins the role's title cap with the caller's maxScale and its bar's cap", () => {
    assert.match(
      humText,
      /capScale\(\s*capScale\(maxScale, around\),\s*nativeTitleMaxScale\(platform, type\),?\s*\)/,
    );
  });

  it("hands the joined cap to the system text size and the preview scale", () => {
    assert.match(humText, /maxFontSizeMultiplier=\{limit\}/);
    assert.match(humText, /Math\.min\(override, limit \?\? override\)/);
  });

  it("stops the record title at 40 even where its caller allows 2×", () => {
    for (const platform of ["ios", "android"] as const)
      for (const role of ["large-title", "title-page"] as const) {
        const limit = capScale(
          recordTextMaxScale,
          nativeTitleMaxScale(platform, role),
        );
        assert.ok(limit !== undefined, `${platform} ${role}`);
        const drawn = nativeType[platform][role].size * limit;
        assert.ok(
          Math.abs(drawn - displayTitleCap) < 1e-9,
          `${platform} ${role} draws ${drawn}`,
        );
      }
  });

  it("leaves body and meta to the caller's cap alone", () => {
    for (const role of ["body", "meta", "row-title"] as const)
      assert.equal(
        capScale(recordTextMaxScale, nativeTitleMaxScale("ios", role)),
        recordTextMaxScale,
        role,
      );
  });
});

describe("wholeWordScale (#1345)", () => {
  it("shrinks a row's title only as far as its longest word needs", () => {
    // A 17pt title on a 402pt iPhone at the largest text, 3.1 times.
    const at = (title: string) => wholeWordScale(title, 17, 346);
    assert.ok(at("Replace worn dock leveller lip pin") >= 3.1);
    const long = at("Clean checkweigher load cell");
    assert.ok(long < 3.1 && long * 17 * 0.61 * "checkweigher".length <= 346);
    assert.equal(at("Counterclockwise-turntables"), recordTextMaxScale);
    // "Complete" in the status sheet is 278pt wide at 3.1 times, in 276pt.
    const row = wholeWordScale("Complete", 17, 276);
    assert.ok(row * (278 / 3.1) <= 276 && row > 2.8);
  });
});
