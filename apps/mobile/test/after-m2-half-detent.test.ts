import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { spacing } from "@hum/tokens";
import * as model from "../src/shell/detent-sheet.ts";
import {
  copy,
  draftKey,
  draftsFor,
  fieldLabel,
  type Platform,
  partsOf,
  phones,
  reportScene,
  type Scene,
} from "./report-problem-scene.ts";

// After-M2 design review, P4: at half, Report a problem's pinned action
// covered What's wrong?. Half is now the taller of 50% of the window and the
// height that shows the first field whole, 12pt clear above the pinned
// action, up to 70% of the window. Past that the sheet opens at full.

type FirstField = { fieldBottom: number; barHeight: number };
const detentTopsOf = model.detentTopsOf as (
  height: number,
  topInset: number,
  first?: FirstField | null,
) => model.DetentTops;
/** How much of the window half shows. */
const halfOf = (height: number, first?: FirstField | null) => {
  const tops = detentTopsOf(height, 24, first);
  return tops.closed - tops.half;
};

describe("the half detent's height (P4)", () => {
  it("is 50% of the window with no first field, or where that shows it", () => {
    assert.equal(halfOf(900), 450);
    assert.equal(halfOf(900, null), 450);
    assert.equal(halfOf(900, { fieldBottom: 338, barHeight: 100 }), 450);
  });

  it("grows to show the first field whole, 12pt clear above the pinned action", () => {
    assert.equal(spacing.md, 12);
    assert.equal(halfOf(900, { fieldBottom: 339, barHeight: 100 }), 451);
    assert.equal(halfOf(900, { fieldBottom: 413, barHeight: 92 }), 517);
    assert.ok(halfOf(915, { fieldBottom: 412.6, barHeight: 92 }) >= 516.6);
  });

  it("stops at 70% of the window", () => {
    assert.equal(halfOf(900, { fieldBottom: 518, barHeight: 100 }), 630);
    assert.equal(halfOf(900, { fieldBottom: 700, barHeight: 100 }), 630);
  });

  it("never stands above full", () => {
    const tops = detentTopsOf(60, 47, { fieldBottom: 400, barHeight: 90 });
    assert.equal(tops.half, tops.full);
  });

  it("opens at half up to the 70%, and at full past it", () => {
    const opens = (fieldBottom: number, kept = false) => {
      const first = { fieldBottom, barHeight: 100 };
      const tops = detentTopsOf(900, 24, first);
      return model.openingDetentOf({ large: false, kept, ...first, tops });
    };
    assert.equal(opens(413), "half");
    assert.equal(opens(518), "half");
    assert.equal(opens(519), "full");
    assert.equal(opens(120, true), "full");
  });
});

/** Where the sheet's top edge was last drawn. */
const topOf = (s: Scene) => s.placed().at(-1)?.top;

/** What half should be, from the field with the content at its top and the
 * docked bar, both as drawn now with the keyboard down. */
function ruleNow(s: Scene, platform: Platform) {
  const p = partsOf(s.show());
  const edge = topOf(s) as number;
  const field = s.at(p.field);
  const scrolled = s.at(p.scroll).y - s.at(p.content).y;
  const first = {
    fieldBottom: field.y + field.height + scrolled - edge,
    barHeight: s.at(p.bar).height,
  };
  const { height, topInset } = phones[platform];
  return detentTopsOf(height, topInset, first);
}

/** How far What's wrong? ends above the pinned action. */
function clearOf(s: Scene) {
  const p = partsOf(s.show());
  const field = s.at(p.field);
  return s.at(p.bar).y - (field.y + field.height);
}

for (const platform of ["ios", "android"] as const)
  describe(`Report a problem at half (P4), ${platform === "ios" ? "iPhone 17" : "Pixel 7"}`, () => {
    const { height } = phones[platform];

    for (const reduceMotion of [false, true])
      it(`opens there with What's wrong? 12pt clear, in one move${reduceMotion ? ", under Reduce Motion" : ""}`, () => {
        const s = reportScene({ platform, fontScale: 1, reduceMotion });
        s.show();
        assert.equal(s.detent(), "half");
        const half = ruleNow(s, platform).half;
        assert.ok(half < height / 2 && half > height * 0.3, `half at ${half}`);
        assert.ok(clearOf(s) >= 12 && clearOf(s) < 13.5, `${clearOf(s)} clear`);
        for (const p of s.placed().filter((p) => p.opacity > 0))
          assert.ok(p.top === height || p.top === half, `drawn at ${p.top}`);
      });

    it("goes back there from full by the grabber", () => {
      const s = reportScene({ platform, fontScale: 1 });
      s.show();
      s.grabber();
      assert.equal(s.detent(), "full");
      s.grabber();
      assert.equal(s.detent(), "half");
      assert.equal(topOf(s), ruleNow(s, platform).half);
      assert.ok(clearOf(s) >= 12);
    });

    it("knows half for a kept draft, which opens at full", () => {
      const drafts = draftsFor();
      const first = reportScene({ platform, fontScale: 1, drafts });
      first.show();
      first.focus(fieldLabel);
      first.type("Belt slipping");
      first.blur();
      first.press(copy.cancel);
      const s = reportScene({ platform, fontScale: 1, drafts });
      s.show();
      assert.equal(s.detent(), "full");
      s.grabber();
      assert.equal(s.detent(), "half");
      assert.ok(clearOf(s) >= 12, `${clearOf(s)} clear`);
    });

    it("keeps what was typed when a pressed notification takes the sheet away", () => {
      const drafts = draftsFor();
      const first = reportScene({ platform, fontScale: 1, drafts });
      first.show();
      first.focus(fieldLabel);
      first.type("Belt slipping");
      first.show();
      assert.equal(drafts.get(draftKey), "Belt slipping");
      first.type("");
      first.show();
      assert.equal(drafts.get(draftKey), undefined);
    });

    it("isn't thrown off by the keyboard's bar or scrolled content", () => {
      const s = reportScene({ platform, fontScale: 1 });
      s.show();
      s.focus(fieldLabel);
      s.grabber();
      s.keyboardUp();
      s.type("1\n2\n3\n4\n5\n6\n7\n8");
      const q = partsOf(s.show());
      s.scrollTo(s.at(q.content).height - s.at(q.scroll).height);
      const r = partsOf(s.show());
      assert.ok(s.at(r.content).y < s.at(r.scroll).y, "scrolled");
      s.type("1\n2\n3\n4\n5\n6\n7");
      const tall = partsOf(s.show());
      const field = s.at(tall.field).height;
      const before = s.placed().length;
      s.blur();
      s.keyboardDown();
      s.grabber();
      assert.equal(s.detent(), "half");
      const now = s.at(partsOf(s.show()).field).height;
      assert.ok(Math.abs(now - field) < 0.01, `${now} is still ${field}`);
      const rule = ruleNow(s, platform).half;
      assert.equal(topOf(s), rule);
      const on = new Set(
        s
          .placed()
          .slice(before)
          .map((p) => p.top),
      );
      assert.deepEqual(
        [...on].sort(),
        [ruleNow(s, platform).full, rule].sort(),
      );
    });

    it("moves with a field that grows at half, never under a finger", () => {
      const s = reportScene({ platform, fontScale: 1 });
      s.show();
      const was = topOf(s) as number;
      s.focus(fieldLabel);
      s.touch(true);
      s.type("1\n2\n3\n4\n5\n6");
      assert.equal(s.detent(), "half");
      assert.equal(topOf(s), was, "held while the finger is down");
      s.touch(false);
      assert.ok((topOf(s) as number) < was, "it rises once the finger lifts");
      assert.ok(clearOf(s) >= 12, `${clearOf(s)} clear`);
      const then = topOf(s) as number;
      s.type("1\n2\n3\n4\n5\n6\n7");
      assert.ok((topOf(s) as number) < then);
      assert.ok(clearOf(s) >= 12 || topOf(s) === Math.ceil(height * 0.3));
    });
  });

it("leaves the largest text sizes' half at 50% of the window", () => {
  const s = reportScene({ platform: "ios", fontScale: 2.143 });
  s.show();
  assert.equal(s.detent(), "full");
  s.grabber();
  assert.equal(topOf(s), detentTopsOf(phones.ios.height, 62).half);
});
