import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme, phoneType } from "@hum/tokens";
import {
  fieldWraps,
  formLook,
  inputLineHeight,
  look,
  noteBorder,
  revealDelta,
  revealOffset,
} from "../src/auth/look.ts";
import { touchTarget } from "../src/shell/layout.ts";

describe("auth screen look", () => {
  it("dims the form to 60% and takes no press while a request runs", () => {
    assert.deepEqual(formLook(true), { opacity: 0.6, pressable: false });
    assert.deepEqual(formLook(false), { opacity: 1, pressable: true });
  });

  it("sets a page's title bold on both phones, in the record title's size", () => {
    const size = { ios: [28, 33, "700"], android: [26, 33, "700"] };
    for (const platform of ["ios", "android"] as const) {
      const title = phoneType[platform].recordTitle;
      assert.deepEqual(
        [title.fontSize, title.lineHeight, title.fontWeight],
        size[platform],
      );
    }
  });

  it("borders a redline note in the signal colour at 24%, as on web", () => {
    assert.equal(noteBorder(humTheme.light.redline), "rgba(215, 52, 49, 0.24)");
    assert.equal(
      noteBorder(humTheme.dark.redline),
      "rgba(254, 166, 156, 0.24)",
    );
  });

  it("wraps Android's first-run name and email at 100%, and any field but a password at 200%", () => {
    const field = {
      platform: "android" as const,
      fontScale: 1,
      secure: false,
      wrapsOnAndroid: true,
    };
    assert.equal(fieldWraps(field), true);
    assert.equal(fieldWraps({ ...field, wrapsOnAndroid: false }), false);
    assert.equal(fieldWraps({ ...field, platform: "ios" }), false);
    assert.equal(
      fieldWraps({
        ...field,
        platform: "ios",
        wrapsOnAndroid: false,
        fontScale: 2,
      }),
      true,
    );
    assert.equal(fieldWraps({ ...field, secure: true, fontScale: 2 }), false);
  });

  it("lets the draft description wrap on iPhone at standard text size", () => {
    const prompt = {
      platform: "ios" as const,
      fontScale: 1,
      secure: false,
      wrapsOnAndroid: true,
      wrapsOnIos: true,
    };
    assert.equal(fieldWraps(prompt), true);
    assert.equal(fieldWraps({ ...prompt, secure: true }), false);
  });

  it("spaces a wrapping Android field's lines 22dp apart, as the field's 16/22 text (#1363)", () => {
    assert.equal(inputLineHeight({ platform: "android", wraps: true }), 22);
    assert.equal(
      inputLineHeight({ platform: "android", wraps: false }),
      undefined,
    );
    assert.equal(inputLineHeight({ platform: "ios", wraps: true }), undefined);
  });

  it("centres Android's eye 12dp in from the outline, in its 48dp target", () => {
    assert.equal((touchTarget.android.size - look.android.eyeIcon) / 2, 12);
  });

  it("scrolls a focused field clear of the pinned primary, never past its top", () => {
    const view = { top: 100, height: 300 };
    // In view with its margin: no scroll.
    assert.equal(revealDelta(view, { top: 300, height: 56 }, 16), 0);
    // Password under the pinned bar while the keyboard is up: up into view.
    assert.equal(revealDelta(view, { top: 380, height: 52 }, 16), 48);
    // Scrolled past: back down to it.
    assert.equal(revealDelta(view, { top: 90, height: 52 }, 16), -26);
    // Taller than the view: its top stays in view.
    assert.equal(revealDelta(view, { top: 150, height: 400 }, 16), 34);
  });
  describe("scrolls a focused field's group to a place in the content (#930)", () => {
    // What's wrong?'s label from 100 and its field 130–218, in a body that
    // shows 300.
    const group = { top: 100, bottom: 218 };
    const field = { top: 130, bottom: 218 };
    const at = (offset: number, height = 300, g = group, f = field) =>
      revealOffset({ offset, height, group: g, field: f, margin: 16 });

    it("leaves a group already in view where it is", () => {
      assert.equal(at(0), null);
      assert.equal(at(60), null);
      assert.equal(at(84), null);
      assert.equal(at(84.3), null);
    });

    it("shows the label and the field whole, 16pt clear of each edge", () => {
      // Scrolled past: back to the label's top, 16 under the body's top.
      assert.equal(at(200), 84);
      // Below the body: up until the field's bottom is 16 over its bottom.
      const low = { top: 500, bottom: 618 };
      const lowField = { top: 530, bottom: 618 };
      assert.equal(at(0, 300, low, lowField), 334);
    });

    it("splits the room evenly when 16pt each side doesn't fit", () => {
      // 130 shown for 118: 6 each side.
      assert.equal(at(0, 130), 94);
      assert.equal(at(300, 130), 94);
    });

    it("keeps the field whole on the body's bottom with as much label as fits", () => {
      // 100 shown for 118: the field ends on the body's bottom.
      assert.equal(at(0, 100), 118);
      assert.equal(at(500, 100), 118);
      assert.equal(at(118, 100), null);
    });

    it("keeps the top of a field taller than the body", () => {
      assert.equal(at(0, 80), 130);
      assert.equal(at(400, 80), 130);
    });

    it("answers a stale offset as the true one on the same side", () => {
      // UIKit pulled the offset in from 561 to 403 while onScroll still says
      // 561: both past the group, both scroll to the same place.
      const g = { top: 200, bottom: 318 };
      const f = { top: 230, bottom: 318 };
      assert.equal(at(561, 300, g, f), at(403, 300, g, f));
      assert.equal(at(561, 300, g, f), 184);
      // Both short of it: the same place too.
      const low = { top: 700, bottom: 818 };
      const lowField = { top: 730, bottom: 818 };
      assert.equal(at(100, 300, low, lowField), at(300, 300, low, lowField));
      // And again from where it asked for: nothing more to do.
      assert.equal(at(184, 300, g, f), null);
    });

    it("never scrolls above the content's top", () => {
      assert.equal(
        at(50, 300, { top: 4, bottom: 122 }, { top: 34, bottom: 122 }),
        0,
      );
      assert.equal(
        at(0, 300, { top: 4, bottom: 122 }, { top: 34, bottom: 122 }),
        null,
      );
    });
  });
});
