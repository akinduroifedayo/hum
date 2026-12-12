import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  DRAG_LOCK,
  detentTopsOf,
  dragLeavesKeyboard,
  KEYBOARD_LEAVE_HOLD,
  leavingInsetOf,
  sheetPaddingOf,
} from "../src/shell/detent-sheet.ts";
import type { Drawn } from "./render-bar.ts";
import {
  fieldLabel,
  lastLineOf,
  partsOf,
  phones,
  reportScene,
  type Scene,
} from "./report-problem-scene.ts";

// #824 G1, the QA lead on main (#966, 579c89cd), iPhone 17 at standard
// text: in Report a problem with the keyboard up, a drag on the handle from
// full toward half took the pinned action, then the typed line, behind the
// keyboard for 300ms and more (two frames 300ms apart); Comments' action row
// did the same. The sheet's keyboard padding shrinks as it moves toward half
// (sheetKeyboardInsetOf), and the keyboard stayed up until the release.
//
// The design lead's ruling (#824, 7653433865): on iOS the keyboard leaves the
// moment the sheet starts to move, past the 12pt drag lock, as on Android;
// not on touch-down, not for a content scroll. The keyboard's motion is the
// system's own. Pass mark: from the first frame the sheet moves, the pinned
// action and the typed line are never behind the keyboard. Report a problem,
// Comments and Close-out share DetentSheet, so its drag does it for all.
//
// While the keyboard leaves, the sheet holds its content's padding at the
// keyboard's height and lets it go with an ease-in over twice the keyboard's
// own duration: never faster than a keyboard whose motion starts at least as
// fast as a straight line, the iOS keyboard's included.

const sheet = readFileSync(
  new URL("../src/shell/DetentSheet.tsx", import.meta.url),
  "utf8",
);

const iphone = phones.ios;
const tops = detentTopsOf(iphone.height, 62);
const keyboard = iphone.keyboard;
/** The iOS keyboard's will-hide duration, in ms. */
const duration = 250;
const frame = 1000 / 120;

/** How far the keyboard has gone, 0 to 1, `t` ms into its hide. */
const curves: Record<string, (t: number) => number> = {
  linear: (t) => Math.min(1, t / duration),
  "ease-out": (t) => 1 - (1 - Math.min(1, t / duration)) ** 3,
  // A critically damped spring, 90% there at the duration and still settling.
  spring: (t) => {
    const w = 3.89 / duration;
    return 1 - (1 + w * t) * Math.exp(-w * t);
  },
  "ease-in-out": (t) => {
    const x = Math.min(1, t / duration);
    return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
  },
};

/** The drags: the QA lead's 1.4s from full toward half, and a brisk one. */
const drags = {
  "1.4s toward half": (tops.half - tops.full) / 1400,
  brisk: 1,
};

/** Report a problem at full, a line typed, the keyboard up. */
function typing(fontScale: number) {
  const s = reportScene({ platform: "ios", fontScale });
  let drawn = s.show();
  if (s.detent() === "half") drawn = s.grabber();
  const p = partsOf(drawn);
  drawn = s.scrollTo(s.at(p.content).height - s.at(p.scroll).height);
  s.focus(fieldLabel);
  drawn = s.keyboardUp();
  drawn = s.type("Belt slipping on the drive");
  return { s, drawn };
}

function measures(s: Scene, drawn: Drawn) {
  const p = partsOf(drawn);
  const button = s.at(p.button);
  const line = lastLineOf(drawn);
  const kbTop = s.keyboardTop();
  assert.ok(kbTop !== null, "the keyboard is up");
  return {
    lineBottom: line.y + line.height,
    buttonBottom: button.y + button.height,
    kbTop,
  };
}

describe("a keyboard-up drag on a detent sheet (#824 G1, design ruling 7653433865)", () => {
  it("lets the keyboard go as the sheet starts to move, not with none up", () => {
    // Both platforms since design ruling 7654506274 (the grabber drag).
    assert.equal(dragLeavesKeyboard(keyboard), true);
    assert.equal(dragLeavesKeyboard(0), false);
  });

  it("lets the held padding go with an ease-in over twice the keyboard's duration", () => {
    assert.equal(KEYBOARD_LEAVE_HOLD, 2);
    assert.equal(leavingInsetOf(keyboard, 0, duration), keyboard);
    assert.equal(leavingInsetOf(keyboard, -5, duration), keyboard);
    assert.equal(leavingInsetOf(keyboard, 2 * duration, duration), 0);
    assert.equal(leavingInsetOf(keyboard, duration, duration), keyboard * 0.75);
    // A keyboard with no motion (iOS can send 0) leaves it at once.
    assert.equal(leavingInsetOf(keyboard, 0, 0), 0);
  });

  it("pads by the held inset where the sheet's own would be less", () => {
    const midway = (tops.half + tops.full) / 2;
    assert.equal(sheetPaddingOf(midway, tops, keyboard, 0), keyboard / 2);
    assert.equal(sheetPaddingOf(midway, tops, keyboard, keyboard), keyboard);
    assert.equal(sheetPaddingOf(tops.full, tops, keyboard, 0), keyboard);
    assert.equal(sheetPaddingOf(tops.half, tops, 0, 100), 100);
  });

  for (const fontScale of [1, 2.143, 2.643])
    for (const [curve, gone] of Object.entries(curves))
      for (const [drag, speed] of Object.entries(drags))
        it(`keeps the action and the typed line above the keyboard, every frame: iPhone 17 at ${fontScale}×, a ${curve} keyboard, a ${drag} drag`, () => {
          const { s, drawn } = typing(fontScale);
          const at = measures(s, drawn);
          // Before the drag the sheet shows both above the keyboard.
          assert.ok(at.buttonBottom <= at.kbTop + 0.5);
          assert.ok(at.lineBottom <= at.kbTop + 0.5);
          // Where the action ends, from the sheet's bottom edge, docked with
          // the keyboard down (its home-indicator padding back): from the
          // scene, as the bar docks with the keyboard's will-hide.
          const docked = s.keyboardDown();
          const dockedGap =
            iphone.height -
            (s.at(partsOf(docked).button).y +
              s.at(partsOf(docked).button).height);
          const upGap = at.kbTop - at.buttonBottom;
          const lineFromTop = at.lineBottom - tops.full;
          const fails: string[] = [];
          // Frame 0: the sheet moves past the lock and the keyboard is told
          // to go; its will-hide comes a frame later.
          for (
            let n = 0;
            n * frame <= 2 * KEYBOARD_LEAVE_HOLD * duration;
            n++
          ) {
            const t = n * frame;
            const top = Math.min(tops.half, tops.full + DRAG_LOCK + speed * t);
            const k = t - frame; // into the keyboard's hide
            const kbTop =
              k < 0 ? at.kbTop : iphone.height - keyboard * (1 - gone(k));
            const held = leavingInsetOf(keyboard, k, duration);
            const padding = sheetPaddingOf(
              top,
              tops,
              k < 0 ? keyboard : 0,
              held,
            );
            // Before will-hide the bar is in flow above the padding; after,
            // it is docked on it, its home-indicator padding back.
            const buttonBottom =
              k < 0
                ? iphone.height - padding - upGap
                : iphone.height - padding - dockedGap;
            const lineBottom = top + lineFromTop;
            if (buttonBottom > kbTop + 0.5)
              fails.push(
                `${t.toFixed(0)}ms: action ends ${buttonBottom.toFixed(1)}, keyboard at ${kbTop.toFixed(1)}`,
              );
            if (lineBottom > kbTop + 0.5)
              fails.push(
                `${t.toFixed(0)}ms: typed line ends ${lineBottom.toFixed(1)}, keyboard at ${kbTop.toFixed(1)}`,
              );
          }
          assert.deepEqual(fails, []);
        });

  it("the sheet lets the keyboard go as its drag starts, and only then", () => {
    const activate = sheet.match(
      /onActivate: \(\) => \{[\s\S]*?\n {4}\},/,
    )?.[0];
    assert.ok(activate, "the pan's onActivate");
    assert.match(activate, /dragLeavesKeyboard\(insetNow\.get\(\)\)/);
    assert.match(activate, /held\.set\(insetNow\.get\(\)\)/);
    assert.match(activate, /scheduleOnRN\(leaveKeyboard\)/);
    const touch = sheet.match(/onTouches(Down|Move): [\s\S]*?\n {4}\},/g) ?? [];
    for (const t of touch) assert.doesNotMatch(t, /Keyboard|leaveKeyboard/);
  });

  it("holds the padding until the keyboard's will-hide, then lets it go as leavingInsetOf does", () => {
    const leave = sheet.match(
      /const leaveKeyboard = \(\) => \{[\s\S]*?\n {2}\};/,
    )?.[0];
    assert.ok(leave, "leaveKeyboard");
    // iOS's will-hide; Android's did-hide (keyboardLeaveOf).
    assert.match(leave, /const leaving = keyboardLeaveOf\(ios\);/);
    assert.match(leave, /Keyboard\.addListener\(leaving\.event,/);
    assert.match(leave, /Keyboard\.dismiss\(\)/);
    assert.match(
      leave,
      /withTiming\(0, \{\s*duration: e\.duration \* KEYBOARD_LEAVE_HOLD,\s*easing: Easing\.in\(Easing\.quad\),?\s*\}\)/,
    );
    assert.match(
      sheet,
      /paddingBottom: sheetPaddingOf\(\s*top\.get\(\),\s*tops,\s*keyboardInset,\s*held\.get\(\),?\s*\)/,
    );
  });
});

// The QA lead on 579c89cd, iPhone at 2.643× with Reduce Motion on: the
// pinned action covered all but a 14pt strip of the focused field.
describe("Report a problem under Reduce Motion at the largest text (#824 G1)", () => {
  for (const scheme of ["light", "dark"] as const)
    it(`shows What's wrong? and the typed line above the action: iPhone 17 at 2.643×, ${scheme}`, () => {
      const s = reportScene({
        platform: "ios",
        fontScale: 2.643,
        scheme,
        reduceMotion: true,
      });
      let drawn = s.show();
      if (s.detent() === "half") drawn = s.grabber();
      const p = partsOf(drawn);
      drawn = s.scrollTo(s.at(p.content).height - s.at(p.scroll).height);
      s.focus(fieldLabel);
      drawn = s.keyboardUp();
      drawn = s.type("Belt slipping on the drive\nSqueal at start-up");
      const bar = s.at(partsOf(drawn).bar);
      const field = s.at(partsOf(drawn).field);
      const line = lastLineOf(drawn);
      assert.ok(
        field.y + field.height <= bar.y + 0.5,
        `the field ends at ${field.y + field.height}, the bar starts at ${bar.y}`,
      );
      assert.ok(
        line.y + line.height <= bar.y + 0.5,
        `the typed line ends at ${line.y + line.height}, the bar starts at ${bar.y}`,
      );
    });
});
