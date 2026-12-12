import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { disabledOpacity } from "@hum/tokens";
import { landingOf, TAP_GUARD_MS, tapsAllowed } from "../src/shell/gestures.ts";
import {
  type CloseOutGap,
  slideOnThumb,
  slideProgressOf,
  slideReasonOf,
  slideReleaseOf,
  slideSizeOf,
  slideStateOf,
} from "../src/work-orders/close-out-model.ts";
import { checklistCopy, closeOutCopy } from "../src/work-orders/copy.ts";
import { type Drawn, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #824 G3, DESIGN.md › Phone gestures: slide to complete, moved off
// PanResponder onto Gesture Handler and Reanimated. Three changes from #145
// are meant: the drag starts on the thumb, a short release springs back over
// 300ms with no bounce, and the commit is one Medium haptic.

const source = readFileSync(
  new URL("../src/work-orders/SlideToComplete.tsx", import.meta.url),
  "utf8",
);
const sheet = readFileSync(
  new URL("../src/work-orders/CloseOutSheet.tsx", import.meta.url),
  "utf8",
);
const size = slideSizeOf(false);
const width = 358;
const travel = width - size.thumbWidth - 2 * size.inset;

describe("slide to complete starts on the thumb (#824 G3)", () => {
  it("of two drags of the same length, only the thumb drag commits", () => {
    const dx = travel * 0.9;
    const thumbTouch = size.inset + size.thumbWidth / 2;
    const trackTouch = size.inset + size.thumbWidth + 40;
    assert.equal(slideOnThumb(thumbTouch, 0, size), true);
    assert.equal(slideOnThumb(trackTouch, 0, size), false);
    const release = (x: number) =>
      slideReleaseOf({
        onThumb: slideOnThumb(x, 0, size),
        dx,
        trackWidth: width,
        size,
      });
    assert.equal(release(thumbTouch), "commit");
    assert.equal(release(trackTouch), "back");
  });

  it("finds the thumb where it is while it springs back", () => {
    assert.equal(slideOnThumb(size.inset + 100 + 10, 100, size), true);
    assert.equal(slideOnThumb(size.inset + 10, 100, size), false);
  });

  it("commits at 82% of its travel and goes back short of it", () => {
    const at = (share: number) =>
      slideReleaseOf({
        onThumb: true,
        dx: travel * share,
        trackWidth: width,
        size,
      });
    assert.equal(at(0.81), "back");
    assert.equal(at(0.82), "commit");
  });

  it("is a thumb-only, sideways Gesture Handler pan, not a PanResponder", () => {
    assert.doesNotMatch(source, /PanResponder/);
    assert.match(source, /usePanGesture\(/);
    assert.match(source, /failOffsetY:/);
    assert.match(source, /onThumb\.set\(slideOnThumb\(e\.x/);
  });
});

describe("slide to complete lands (#824 G3)", () => {
  it("springs back over 300ms with no bounce", () => {
    assert.deepEqual(landingOf("snapBack", false), {
      kind: "spring",
      duration: 300,
      dampingRatio: 0.85,
      overshootClamping: true,
    });
  });

  it("clamps any overshoot at the track start", () => {
    // The drag is clamped to the track, and the spring back never passes 0.
    assert.equal(slideProgressOf(-40, width, size), 0);
    assert.equal(slideProgressOf(-travel * 3, width, size), 0);
    assert.match(
      source,
      /slideProgressOf\(start\.get\(\) \+ e\.translationX, width, size\) \* travel/,
    );
    assert.match(source, /overshootClamping: landing\.overshootClamping/);
    assert.match(source, /if \(!onComplete\(\)\) land\(0\)/);
  });

  it("fades over 150ms under Reduce Motion", () => {
    assert.deepEqual(landingOf("snapBack", true), {
      kind: "fade",
      duration: 150,
    });
  });

  it("commits with one Medium haptic", () => {
    assert.match(source, /impactAsync\(ImpactFeedbackStyle\.Medium\)/);
    assert.doesNotMatch(source, /notificationAsync/);
    assert.equal(source.match(/impactAsync\(/g)?.length, 1);
  });
});

describe("slide to complete states (#824 G3)", () => {
  it("is locked while something required is missing or the keyboard is up", () => {
    const of = (busy: boolean, missing: boolean, keyboardUp: boolean) =>
      slideStateOf({ busy, missing, keyboardUp });
    assert.equal(of(false, false, false), "ready");
    assert.equal(of(false, true, false), "locked");
    assert.equal(of(false, false, true), "locked");
    assert.equal(of(true, true, true), "busy");
  });

  it("ignores taps for 500ms after a state change", () => {
    assert.equal(TAP_GUARD_MS, 500);
    assert.equal(tapsAllowed(1_000, null), true);
    assert.equal(tapsAllowed(1_250, 1_000), false);
    assert.equal(tapsAllowed(1_499, 1_000), false);
    assert.equal(tapsAllowed(1_500, 1_000), true);
  });

  it("guards the slide and the button, and dims a locked thumb to 45%", () => {
    assert.match(source, /const guarded = useTapGuard\(state\)/);
    assert.match(
      source,
      /onPress=\{disabled \|\| guarded \? undefined : onButton\}/,
    );
    assert.match(source, /const ready = state === "ready" && !guarded/);
    assert.match(
      source,
      /state === "locked" && \{ opacity: disabledOpacity \}/,
    );
    assert.equal(disabledOpacity, 0.45);
  });

  it("means 45% opacity when locked, not 45% of the travel", () => {
    assert.doesNotMatch(source, /0\.45\s*\*|\*\s*0\.45/);
    assert.doesNotMatch(source, /opacity: 0\.4\b/);
    assert.match(source, /disabled: \{ opacity: disabledOpacity \}/);
  });

  it("keeps Complete with a button under the track in every state", () => {
    assert.equal(closeOutCopy.completeButton, "Complete with a button");
    assert.match(source, /label=\{words\.completeButton\}/);
  });

  it("has no older Or tap to complete line left", () => {
    for (const text of [source, sheet, JSON.stringify(closeOutCopy)])
      assert.doesNotMatch(text, /tap to complete/i);
  });
});

describe("slide to complete's locked reason (#824 G3, Build values)", () => {
  const gaps = (...fields: CloseOutGap["field"][]): CloseOutGap[] =>
    fields.map((field) => ({ field, reason: "empty" }));
  const reason = (g: CloseOutGap[], checklist: string[] | null = null) =>
    slideReasonOf({ checklist, gaps: g, workType: "corrective" });

  it("is the summary the sheet already has: N fields needed, Go to <field>", () => {
    assert.equal(
      reason(gaps("problem", "cause")),
      "2 fields needed to complete. Go to Problem",
    );
    assert.equal(
      reason(gaps("remedy")),
      "1 field needed to complete. Go to Remedy",
    );
  });

  it("is the checklist line when the checklist stops it, as attempt checks it first", () => {
    assert.equal(
      reason(gaps("problem"), [
        checklistCopy.stepsLeft(2),
        checklistCopy.goToStep(3),
      ]),
      `${checklistCopy.stepsLeft(2)}. ${checklistCopy.goToStep(3)}`,
    );
  });

  it("gives no reason when nothing is missing (a keyboard-only lock)", () => {
    assert.equal(reason([]), null);
    assert.equal(
      slideStateOf({ busy: false, missing: false, keyboardUp: true }),
      "locked",
    );
  });

  it("adds no new line: the sheet passes the summary's words and attempt", () => {
    assert.match(sheet, /const slideReason = slideReasonOf\(\{/);
    assert.match(sheet, /gaps: local,\s+workType: order\.work_type,/);
    assert.match(
      sheet,
      /missing=\{slideReason\}\s+onComplete=\{attempt\}\s+onMissing=\{\(\) => void attempt\(\)\}/,
    );
    assert.match(source, /missing: missing !== null,/);
  });

  it("a drag on the locked thumb or a tap on the track brings it up and moves nothing", () => {
    assert.match(
      source,
      /const explain = state === "locked" && missing !== null && !guarded;/,
    );
    assert.match(source, /enabled: ready \|\| explain,/);
    assert.match(
      source,
      /onActivate: \(\) => \{\s+if \(explain && onThumb\.get\(\)\) scheduleOnRN\(onMissing\);/,
    );
    // Locked, the thumb never moves and never commits.
    assert.match(
      source,
      /onUpdate: \(e\) => \{\s+if \(explain \|\| !onThumb\.get\(\)\) return;/,
    );
    assert.match(
      source,
      /onDeactivate: \(e\) => \{\s+if \(explain \|\| !onThumb\.get\(\)\) return;/,
    );
    assert.match(
      source,
      /useTapGesture\(\{\s+enabled: explain,\s+onActivate: \(\) => \{\s+scheduleOnRN\(onMissing\);/,
    );
    assert.match(source, /const gesture = useCompetingGestures\(pan, tap\);/);
    assert.match(source, /<GestureDetector gesture=\{gesture\}>/);
  });

  it("is the slide's screen-reader hint while locked for something missing", () => {
    assert.match(
      source,
      /accessibilityHint=\{\s+state === "locked" && missing !== null \? missing : words\.slideHint\s+\}/,
    );
  });
});

/** The track as shipped, in Yoga, at `fontScale` on a `width` wide screen. */
function drawTrack(width: number, fontScale: number): Drawn {
  const world = {
    platform: "ios" as const,
    fontScale,
    width,
    sync: { kind: "synced" } as never,
  };
  const frames = mount(world, "work-orders/SlideToComplete.tsx", "SlideTrack", {
    words: closeOutCopy,
    slideSizeOf,
    useSharedValue: (value: unknown) => ({ get: () => value, set: () => {} }),
    useAnimatedStyle: () => ({}),
    usePanGesture: () => ({}),
    useTapGesture: () => ({}),
    useCompetingGestures: () => ({}),
    GestureDetector: ({ children }: { children: unknown }) => children,
    Animated: { View: "View" },
  }).show(() => ({
    code: "WO-1048",
    state: "ready",
    guarded: false,
    missing: null,
    onComplete: () => true,
    onMissing: () => {},
  }));
  return frames.at(-1) as Drawn;
}

describe("slide to complete at 200% text (#824 G3, audit)", () => {
  const parts = (d: Drawn) => {
    const label = d.parts.find(
      (p) => p.type === "HumText" && p.props.children === closeOutCopy.slide,
    );
    const track = d.parts.find((p) => p.props.accessibilityRole === "button");
    assert.ok(label && track);
    return { label: frame(label.node), track: frame(track.node) };
  };

  it("keeps one line and the 56pt track at the default size", () => {
    const { label, track } = parts(drawTrack(358, 1));
    assert.equal(track.height, 56);
    assert.ok(
      label.y >= track.y && label.y + label.height <= track.y + track.height,
    );
  });

  for (const width of [320, 358]) {
    it(`wraps the label inside a taller track at ${width}pt, never clipped`, () => {
      const { label, track } = parts(drawTrack(width, 2));
      // Two lines or more: the label wrapped rather than ran under the edge.
      assert.ok(label.height > 17 * 1.2 * 2 - 0.5, `label ${label.height}`);
      assert.ok(track.height >= 80);
      assert.ok(label.y >= track.y, "label top inside the track");
      assert.ok(
        label.y + label.height <= track.y + track.height,
        "label bottom inside the track",
      );
      assert.ok(label.x + label.width <= track.x + track.width);
    });
  }
});
