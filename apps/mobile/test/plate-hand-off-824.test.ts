import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { motion } from "@hum/tokens";
import { type Home, handOffOf } from "../src/home/home.ts";
import { bezierOf, crossFadeOf, tapsAllowed } from "../src/shell/gestures.ts";

// #824 A1, DESIGN.md › Phone gestures: the Now plate's hand-off on phone
// Home after a job is completed. A cross-fade, not a control: the ring and
// shadow never animate, a tap on Later today during the fade opens that job,
// the next plate's secondary works at once and its primary waits 500ms.

const source = readFileSync(
  new URL("../src/work-orders/TodayScreen.tsx", import.meta.url),
  "utf8",
);

const home = (
  featured: string | null,
  done: string[],
): Pick<Home, "featured" | "groups"> => ({
  featured: featured ? { id: featured, inProgress: false } : null,
  groups: { inProgress: [], next: [], onHold: [], upNext: [], done },
});

describe("Now plate hand-off (#824 A1)", () => {
  it("hands off to the next plate when the plate's job is completed", () => {
    assert.equal(handOffOf("wo-1", home("wo-2", ["wo-1"])), "next");
  });

  it("lands on the quiet line after the last job", () => {
    assert.equal(handOffOf("wo-1", home(null, ["wo-1"])), "last");
  });

  it("swaps at once for anything but a completion", () => {
    // Put on hold: the job left for Later today, not Done today.
    assert.equal(handOffOf("wo-1", home("wo-2", [])), null);
    // The same plate, or Home's first draw.
    assert.equal(handOffOf("wo-1", home("wo-1", [])), null);
    assert.equal(handOffOf(null, home("wo-2", [])), null);
  });

  it("cross-fades over --duration-morph on --ease-out, 150ms under Reduce Motion", () => {
    assert.deepEqual(crossFadeOf(false), {
      duration: 200,
      easing: [0.23, 1, 0.32, 1],
    });
    assert.equal(crossFadeOf(true).duration, 150);
    assert.deepEqual(bezierOf(motion.easeOut), [0.23, 1, 0.32, 1]);
    assert.throws(() => bezierOf("ease-out"));
  });

  it("ignores the next primary at 250ms and takes it after 500ms", () => {
    const at = 10_000;
    assert.equal(tapsAllowed(at + 250, at), false);
    assert.equal(tapsAllowed(at + 500, at), true);
    assert.match(
      source,
      /const start = \(id: string\) => \{\n\s+\/\/ #824 A1[^\n]*\n\s+if \(!tapsAllowed\(Date\.now\(\), handOff\.at\)\) return;/,
    );
  });

  it("guards only the primary: the secondary and the plate open at once", () => {
    const plate = source.slice(
      source.indexOf("function NowPlate("),
      source.indexOf("function MoreButton("),
    );
    assert.match(plate, /onPress=\{\(\) => onStart\(order\.id\)\}/);
    assert.match(plate, /onPress=\{\(\) => onOpen\(order\.id, "hold"\)\}/);
    assert.doesNotMatch(plate, /tapsAllowed|handOff/);
  });

  it("animates opacity only, so the card never moves", () => {
    const fade = source.slice(
      source.indexOf("function Fade("),
      source.indexOf("/** The words shared by the plate"),
    );
    assert.match(
      fade,
      /useAnimatedStyle\(\(\) => \(\{ opacity: opacity\.get\(\) \}\)\)/,
    );
    assert.doesNotMatch(fade, /transform|boxShadow|elevation|scale/);
  });

  it("lets taps and screen readers through the plate that's leaving", () => {
    assert.match(source, /pointerEvents=\{leave \? "none" : "auto"\}/);
    assert.match(source, /accessibilityElementsHidden=\{leave\}/);
    assert.match(
      source,
      /importantForAccessibility=\{leave \? "no-hide-descendants" : "auto"\}/,
    );
  });
});
