import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { spacing } from "@hum/tokens";
import { focusedLine } from "../src/auth/look.ts";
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
// pinned action, spacing.lg clear of its line, on Android as on iOS.
const clear = spacing.lg + focusedLine;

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
      close(clearOf(s, "Add a part").below, clear);
    });

  for (const platform of ["android", "ios"] as const)
    it(`when another field takes focus with the keyboard already up, on ${platform}`, () => {
      const s = probe(platform, 100);
      s.focus("Add a part");
      s.keyboardUp();
      s.focus("Note");
      close(clearOf(s, "Note").below, clear);
      s.scrollTo(600);
      s.focus("Add a part");
      close(clearOf(s, "Add a part").above, clear);
    });

  it("and a page opened part of the way down stays there when its field is in sight", () => {
    for (const platform of ["android", "ios"] as const) {
      const s = reportScene({
        platform,
        fontScale: 1,
        file: "../test/after-m2-focus-probe.tsx",
        name: "PageProbe",
        props: { from: 300 },
      });
      s.show();
      const before = clearOf(s, "Add a part").above;
      assert.ok(before > 300 && before < 340, `${before} down the page`);
      s.keyboardUp();
      s.focus("Add a part");
      close(clearOf(s, "Add a part").above, before);
    }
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

  for (const platform of ["android", "ios"] as const)
    it(`at large text, on ${platform}`, () => {
      const s = probe(platform, 560, 2);
      s.focus("Add a part");
      s.keyboardUp();
      close(clearOf(s, "Add a part").below, clear);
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

  it("with the lines it holds as the keyboard comes up, on both phones", () => {
    const cases: [Platform, number, number[]][] = [
      ["ios", 1, [4, 8]],
      ["ios", 1.353, [8]],
      ["ios", 1.786, [5]],
      ["ios", 2.143, [1, 3]],
      ["ios", 2.643, [1, 3]],
      ["android", 1, [4, 8]],
      ["android", 2, [1, 3]],
    ];
    for (const [platform, fontScale, counts] of cases)
      for (const n of counts) {
        const s = reportScene({ platform, fontScale });
        s.show();
        s.focus(fieldLabel);
        s.type(lines(n));
        s.keyboardUp();
        const drawn = s.type(`${lines(n)}.`);
        const p = partsOf(drawn);
        const body = s.at(p.scroll);
        const line = lastLineOf(drawn);
        assert.ok(
          line.y >= body.y - 0.5 &&
            line.y + line.height <= body.y + body.height + 0.5,
          `${platform} at ${fontScale}: line ${n} is off screen (${line.y} to ${line.y + line.height}, body ${body.y} to ${body.y + body.height})`,
        );
      }
  });
});
