import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { spacing } from "@hum/tokens";
import type { Drawn } from "./render-bar.ts";
import {
  fieldLabel,
  lastLineOf,
  type Platform,
  partsOf,
  reportScene,
  type Scene,
} from "./report-problem-scene.ts";

// After-M2 design review, P6: on Android, Add a part took focus in Close-out
// and the body brought only its text line on screen, flush with the pinned
// action, so its row was cut. A focused field now shows whole above the
// pinned action, spacing.lg clear, on Android as on iOS.

const probe = (platform: Platform, above: number, fontScale = 1) => {
  const s = reportScene({
    platform,
    fontScale,
    file: "../test/after-m2-focus-probe.tsx",
    name: "FocusProbe",
    props: { above },
  });
  s.show();
  return s;
};

/** How far the input ends above the body's bottom, and starts below its top. */
function clearOf(s: Scene, label: string) {
  const drawn: Drawn = s.show();
  const of = (test: (p: Drawn["parts"][number]) => boolean) => {
    const part = drawn.parts.find(test);
    assert.ok(part);
    return s.at(part);
  };
  const body = of((p) => p.props.testID === "scroll");
  const field = of(
    (p) => p.props.testID === "input" && p.props.accessibilityLabel === label,
  );
  return {
    below: body.y + body.height - (field.y + field.height),
    above: field.y - body.y,
  };
}

const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1, `${a} clear, not ${b}`);

describe("a focused field shows whole above the pinned action (P6)", () => {
  for (const platform of ["android", "ios"] as const)
    it(`as the keyboard opens, on ${platform}`, () => {
      const s = probe(platform, 560);
      s.focus("Add a part");
      s.keyboardUp();
      close(clearOf(s, "Add a part").below, spacing.lg);
    });

  it("when another field takes focus with the keyboard already up", () => {
    const s = probe("android", 100);
    s.focus("Add a part");
    s.keyboardUp();
    s.focus("Note");
    close(clearOf(s, "Note").below, spacing.lg);
    s.scrollTo(600);
    s.focus("Add a part");
    close(clearOf(s, "Add a part").above, spacing.lg);
  });

  it("but stays where a person scrolled once the keyboard is down", () => {
    const s = probe("android", 560);
    s.focus("Add a part");
    s.keyboardUp();
    s.scrollTo(0);
    s.keyboardDown();
    const drawn = s.show();
    const at = (id: string) => {
      const part = drawn.parts.find((p) => p.props.testID === id);
      assert.ok(part);
      return s.at(part).y;
    };
    assert.equal(at("scroll"), at("content"));
  });

  it("but at large text Android's own scroll is as it was", () => {
    const s = probe("android", 560, 2);
    s.focus("Add a part");
    s.keyboardUp();
    close(clearOf(s, "Add a part").below, 0);
  });
});

// A field taller than the body can't show whole: Android's own scroll keeps
// the line being typed on screen, and the reveal leaves it be.
describe("a field taller than the body keeps its caret line (P6)", () => {
  const lines = (n: number) =>
    Array.from({ length: n }, (_, i) => `Line ${i + 1}`).join("\n");
  it("as it is typed past the body, on Android", () => {
    const s = reportScene({ platform: "android", fontScale: 1 });
    s.show();
    s.focus(fieldLabel);
    s.keyboardUp();
    for (const n of [5, 15, 30, 31, 32]) {
      const drawn = s.type(lines(n));
      const p = partsOf(drawn);
      const body = s.at(p.scroll);
      const line = lastLineOf(drawn);
      assert.ok(
        line.y >= body.y - 0.5 &&
          line.y + line.height <= body.y + body.height + 0.5,
        `line ${n} is off screen`,
      );
    }
  });
});
