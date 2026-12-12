import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  DRAG_LOCK,
  detentTopsOf,
  dragLeavesKeyboard,
  keyboardLeaveOf,
  onGrabberOf,
  sheetDragOf,
  sheetPaddingOf,
} from "../src/shell/detent-sheet.ts";
import {
  fieldLabel,
  lastLineOf,
  partsOf,
  phones,
  reportScene,
} from "./report-problem-scene.ts";

// #824 G1, the design lead's ruling (#824, 7654506274): a drag that starts
// on the grabber always moves the sheet, on both platforms and on all three
// G1 sheets (Report a problem, Comments, Close-out), whatever the content's
// scroll position. Past the 12pt lock the sheet follows the finger and the
// content doesn't scroll; under it, it is still a tap on the grabber button.
// Drags on the content keep today's rule. Landing at half puts the content
// back at its top. With the keyboard up the grabber drag sends the keyboard
// away (ruling 7653433865), on the Pixel as on the iPhone.
//
// The QA lead on #966 (579c89cd), Pixel 7: with Close-out's content scrolled,
// a keyboard-up down-drag left the sheet at full, while Comments (content at
// its top) went to half. All three sheets share DetentSheet.

const sheet = readFileSync(
  new URL("../src/shell/DetentSheet.tsx", import.meta.url),
  "utf8",
);

describe("a drag that starts on the grabber (#824 G1, design ruling 7654506274)", () => {
  it("moves the sheet at full with the content scrolled, past the lock only", () => {
    const at = { dx: 0, detent: "full" as const, atTop: false, grabber: true };
    assert.equal(sheetDragOf({ ...at, dy: DRAG_LOCK + 1 }), "sheet");
    assert.equal(sheetDragOf({ ...at, dy: DRAG_LOCK }), "wait");
    assert.equal(sheetDragOf({ ...at, atTop: true, dy: 40 }), "sheet");
    assert.equal(sheetDragOf({ ...at, detent: "half", dy: -40 }), "sheet");
    assert.equal(sheetDragOf({ ...at, detent: "half", dy: 40 }), "sheet");
    // Sideways is still a sideways control's.
    assert.equal(sheetDragOf({ ...at, dx: 40, dy: 20 }), "other");
  });

  it("leaves content drags as they were", () => {
    const at = { dx: 0, detent: "full" as const, grabber: false };
    assert.equal(sheetDragOf({ ...at, atTop: false, dy: 40 }), "other");
    assert.equal(sheetDragOf({ ...at, atTop: true, dy: 40 }), "sheet");
    assert.equal(sheetDragOf({ ...at, atTop: true, dy: -40 }), "other");
    assert.equal(
      sheetDragOf({ ...at, detent: "half", atTop: false, dy: 40 }),
      "sheet",
    );
  });

  it("starts on the grabber only inside the grabber button's own touch area", () => {
    // The button: 36pt wide, 5pt bar with 8pt above and below, centred.
    const box = { x: 183, y: 0, width: 36, height: 21 };
    const slop = 12;
    assert.equal(onGrabberOf(200, 10, box, slop), true);
    assert.equal(onGrabberOf(183 - slop, 21 + slop, box, slop), true);
    assert.equal(onGrabberOf(183 - slop - 1, 10, box, slop), false);
    assert.equal(onGrabberOf(200, 21 + slop + 1, box, slop), false);
    // Not yet laid out: nothing is the grabber.
    assert.equal(onGrabberOf(200, 10, null, slop), false);
  });

  it("is told where the drag started, from the grabber button's layout and hit slop", () => {
    assert.match(
      sheet,
      /const grabberBox = useSharedValue<GrabberBox \| null>\(null\)/,
    );
    const down = sheet.match(/onTouchesDown: [\s\S]*?\n {4}\},/)?.[0];
    assert.ok(down, "the pan's onTouchesDown");
    assert.match(
      down,
      /fromGrabber\.set\(\s*onGrabberOf\(touch\.x, touch\.y, grabberBox\.get\(\), GRABBER_SLOP\),?\s*\)/,
    );
    const move = sheet.match(/onTouchesMove: [\s\S]*?\n {4}\},/)?.[0];
    assert.ok(move, "the pan's onTouchesMove");
    assert.match(move, /grabber: fromGrabber\.get\(\)/);
    // The drag zone is the button's existing touch area: nothing gets bigger.
    assert.match(sheet, /hitSlop=\{GRABBER_SLOP\}/);
    assert.match(sheet, /const GRABBER_SLOP = spacing\.md;/);
    assert.match(
      sheet,
      /onLayout=\{\(e\) => grabberBox\.set\(e\.nativeEvent\.layout\)\}/,
    );
    // The grabber sits outside the scroll view, so its drag never scrolls it.
    assert.ok(
      sheet.indexOf("hitSlop={GRABBER_SLOP}") <
        sheet.indexOf("<SheetScroll.Provider"),
    );
  });
});

describe("the strip under the grabber belongs to the grabber (#824 G1, verifier note 1 on #977)", () => {
  // The grabber button's hitSlop reaches spacing.md below its frame, but the
  // views after it (the header, or in Comments the scroll view itself) sit on
  // top there, so a touch in that strip landed on them: a drag from it could
  // scroll the content while the sheet moved. The product lead's ruling:
  // keep the target's size and make the strip the grabber's. A view drawn
  // over the content covers exactly that strip, takes the touch, and taps
  // there toggle as the button does; screen readers keep the one button.
  const grabberOf = (
    drawn: ReturnType<ReturnType<typeof reportScene>["show"]>,
  ) => {
    const part = drawn.parts.find(
      (p) => p.type === "Pressable" && p.props.hitSlop !== undefined,
    );
    assert.ok(part, "the grabber button");
    return part;
  };
  for (const platform of ["ios", "android"] as const)
    for (const fontScale of [1, 2.643])
      it(`covers the old hit slop below the bar, drawn over the content: ${platform === "ios" ? "iPhone 17" : "Pixel 7"} at ${fontScale}×`, () => {
        const s = reportScene({ platform, fontScale });
        const drawn = s.show();
        const button = grabberOf(drawn);
        const slop = button.props.hitSlop as number;
        assert.equal(slop, 12, "the button's own touch area is unchanged");
        const box = s.at(button);
        const at = drawn.parts.findIndex(
          (p) => p.props.testID === "grabber-strip",
        );
        assert.ok(at >= 0, "a strip under the grabber");
        const strip = drawn.parts[at];
        assert.ok(strip);
        // Exactly the strip the hit slop names: nothing gets bigger.
        assert.deepEqual(s.at(strip), {
          x: box.x - slop,
          y: box.y + box.height,
          width: box.width + 2 * slop,
          height: slop,
        });
        // Drawn after the content, so it is on top and takes the touch.
        const scroll = partsOf(drawn).scroll;
        assert.ok(at > drawn.parts.indexOf(scroll), "over the scroll view");
        assert.equal(strip.props.collapsable, false, "a real native view");
        // One button for screen readers; the strip is not a second one.
        assert.equal(strip.props.accessible, false);
        assert.equal(strip.props.importantForAccessibility, "no");
        // The pan counts it as the grabber.
        const midX = box.x + box.width / 2;
        for (const dy of [1, 6, 12])
          assert.equal(
            onGrabberOf(midX, box.y + box.height + dy, box, slop),
            true,
          );
        // A tap there toggles, as on the button.
        const before = s.detent();
        (strip.props.onPress as () => void)();
        s.show();
        assert.notEqual(s.detent(), before);
      });
});

describe("landing at half shows the content's top (#824 G1, design ruling 7654506274)", () => {
  // At standard text Report a problem's content fits; larger text scrolls.
  for (const platform of ["ios", "android"] as const)
    for (const fontScale of [2.143, 2.643])
      for (const reduceMotion of [false, true])
        it(`puts the scrolled content back at its top at half: ${platform === "ios" ? "iPhone 17" : "Pixel 7"} at ${fontScale}×${reduceMotion ? ", Reduce Motion" : ""}`, () => {
          const s = reportScene({ platform, fontScale, reduceMotion });
          let drawn = s.show();
          assert.equal(s.detent(), "full", "a fresh sheet opens at full here");
          const p = partsOf(drawn);
          drawn = s.scrollTo(s.at(p.content).height - s.at(p.scroll).height);
          let q = partsOf(drawn);
          assert.ok(
            s.at(q.content).y < s.at(q.scroll).y - 1,
            "the content is scrolled",
          );
          // The grabber's release lands where a tap does: at half.
          drawn = s.grabber();
          assert.equal(s.detent(), "half");
          q = partsOf(drawn);
          assert.equal(s.at(q.content).y, s.at(q.scroll).y);
          assert.ok(s.at(q.label).y >= s.at(q.scroll).y, "What's wrong? shows");
          // Back to full, it stays at its top.
          drawn = s.grabber();
          q = partsOf(drawn);
          assert.equal(s.at(q.content).y, s.at(q.scroll).y);
        });

  it("does it in the shared scroll view, for every G1 sheet", () => {
    const view = sheet.match(
      /export function SheetScrollView\([\s\S]*?\n\}\n/,
    )?.[0];
    assert.ok(view, "SheetScrollView");
    assert.match(view, /if \(sheet\.scrollEnabled\) return;/);
    assert.match(
      view,
      /reveal\.scroll\.current\?\.scrollTo\(\{ y: 0, animated: !reduceMotion \}\)/,
    );
  });
});

for (const platform of ["ios", "android"] as const)
  it(`removes the hide listener and cancels its timer on unmount before keyboard hide (${platform})`, (t) => {
    const s = reportScene({ platform, fontScale: 1 });
    s.show();
    s.focus(fieldLabel);
    s.keyboardUp();
    const { event, goneMs } = keyboardLeaveOf(platform === "ios");
    const before = s.listeners(event);
    const start = t.mock.method(globalThis, "setTimeout");
    const cancel = t.mock.method(globalThis, "clearTimeout");
    s.activatePan();
    assert.equal(s.listeners(event), before + 1);
    const timer = start.mock.calls.find(
      (c) => c.arguments[1] === goneMs,
    )?.result;
    assert.ok(timer);
    const cancelled = () =>
      cancel.mock.calls.some((c) => c.arguments[0] === timer);
    assert.equal(cancelled(), false);
    s.unmount();
    assert.equal(s.listeners(event), 0);
    assert.equal(cancelled(), true);
  });

describe("a keyboard-up grabber drag on the Pixel (#824 G1, rulings 7653433865 and 7654506274)", () => {
  const pixel = phones.android;
  const tops = detentTopsOf(pixel.height, pixel.topInset);
  const keyboard = pixel.keyboard;
  const frame = 1000 / 120;
  // Android's IME hides over about 250ms; keyboardDidHide comes as it ends.
  const duration = 250;
  const curves: Record<string, (t: number) => number> = {
    linear: (t) => Math.min(1, t / duration),
    "ease-out": (t) => 1 - (1 - Math.min(1, t / duration)) ** 3,
    "ease-in-out": (t) => {
      const x = Math.min(1, t / duration);
      return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
    },
  };

  it("lets the keyboard go on both platforms, on each one's own hide event", () => {
    assert.equal(dragLeavesKeyboard(keyboard), true);
    assert.equal(dragLeavesKeyboard(0), false);
    assert.deepEqual(keyboardLeaveOf(true), {
      event: "keyboardWillHide",
      goneMs: 500,
    });
    assert.deepEqual(keyboardLeaveOf(false), {
      event: "keyboardDidHide",
      goneMs: 1000,
    });
  });

  it("holds the padding until the keyboard has gone, then lets it go", () => {
    const activate = sheet.match(
      /onActivate: \(\) => \{[\s\S]*?\n {4}\},/,
    )?.[0];
    assert.ok(activate, "the pan's onActivate");
    assert.match(activate, /dragLeavesKeyboard\(insetNow\.get\(\)\)/);
    const leave = sheet.match(
      /const leaveKeyboard = \(\) => \{[\s\S]*?\n {2}\};/,
    )?.[0];
    assert.ok(leave, "leaveKeyboard");
    assert.match(leave, /const leaving = keyboardLeaveOf\(ios\);/);
    assert.match(leave, /Keyboard\.addListener\(leaving\.event,/);
    assert.match(leave, /\}, leaving\.goneMs\);/);
    // Android's did-hide comes once the keyboard is gone: nothing to ease.
    assert.match(leave, /if \(!ios\) \{\s*held\.set\(0\);\s*return;\s*\}/);
  });

  for (const fontScale of [1, 2.143, 2.643])
    for (const [curve, gone] of Object.entries(curves))
      it(`keeps the action and the typed line above the keyboard, every frame: Pixel 7 at ${fontScale}×, a ${curve} keyboard`, () => {
        const s = reportScene({ platform: "android", fontScale });
        let drawn = s.show();
        if (s.detent() === "half") drawn = s.grabber();
        const p = partsOf(drawn);
        drawn = s.scrollTo(s.at(p.content).height - s.at(p.scroll).height);
        s.focus(fieldLabel);
        drawn = s.keyboardUp();
        drawn = s.type("Belt slipping on the drive");
        const kbUp = s.keyboardTop();
        assert.ok(kbUp !== null);
        const button = s.at(partsOf(drawn).button);
        const line = lastLineOf(drawn);
        const upGap = kbUp - (button.y + button.height);
        const lineFromTop = line.y + line.height - tops.full;
        assert.ok(upGap >= -0.5 && line.y + line.height <= kbUp + 0.5);
        const leaves = dragLeavesKeyboard(keyboard);
        const fails: string[] = [];
        // A brisk 1pt/ms grabber drag from full to half; the keyboard is told
        // to go as it starts and moves a frame later.
        for (let n = 0; n * frame <= 2 * duration; n++) {
          const t = n * frame;
          const top = Math.min(tops.half, tops.full + DRAG_LOCK + t);
          const k = leaves ? t - frame : -1;
          const hidden = k >= duration; // keyboardDidHide has come
          const kbTop = k < 0 ? kbUp : pixel.height - keyboard * (1 - gone(k));
          const inset = hidden ? 0 : keyboard;
          const held = leaves && !hidden ? keyboard : 0;
          const padding = sheetPaddingOf(top, tops, inset, held);
          // Until did-hide the bar is in flow above the padding.
          const buttonBottom = pixel.height - padding - upGap;
          const lineBottom = top + lineFromTop;
          if (hidden) continue; // the keyboard has gone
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
});
