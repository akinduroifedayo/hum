import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as tokens from "@hum/tokens";
import * as primitives from "../src/primitives.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

// #803 (from #505): at the largest text size a segment label never splits a
// word (`Peopl` / `e · 7`). Labels wrap between words and the control grows;
// when one word still can't fit its segment, the segments stack into a
// vertical list of the same choices (DESIGN.md First run › Long text & 200%,
// #676's no mid-word split rule). Both shared phone segmented controls are
// drawn as shipped (render-bar.ts) and every label word is checked against
// the width its text box gets.

const controls = [
  ["People & roles", ["People · 7", "Roles"]],
  ["asset page", ["Details", "Activity · 12"]],
  ["Asset types", ["All · 35", "Starter · 34", "Custom · 1"]],
] as const;
const units = ["US", "Metric"] as const;
const scales = [1, 1.5, 2, 2.4, 3.12];
// A 393pt and a 320pt phone, less the 16pt screen margins.
const widths = [361, 288];
const platforms = ["ios", "android"] as const;

const extra = {
  ...primitives,
  useFormLook: () => ({ opacity: 1, pressable: true }),
  Message: () => h("View"),
};

const world = (
  platform: World["platform"],
  fontScale: number,
  width: number,
): World => ({ platform, fontScale, width, sync: { kind: "saved-on-device" } });

const words = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(words).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : "";

/** The visible label texts of a settled frame, by label. */
function labels(drawn: Drawn, said: readonly string[]) {
  return said.map((label) => {
    const part = drawn.parts.find(
      (p) =>
        p.type === "HumText" &&
        p.props.accessible !== false &&
        words(p.props.children) === label,
    );
    assert.ok(part, `no label ${label}`);
    return { label, part, box: frame(part.node) };
  });
}

/** Words of `label` at `size` wider than the text box they're drawn in. */
function splitWords(scale: number, label: string, size: number, width: number) {
  return label
    .split(/\s+/)
    .filter(
      (word) =>
        [...word].reduce((sum, g) => sum + advance(g), 0) * size * scale >
        width + 0.01,
    );
}

function settle(
  w: World,
  file: string,
  name: string,
  props: Record<string, unknown>,
) {
  const frames = mount(w, file, name, extra).show(() => props);
  return frames[frames.length - 1] as Drawn;
}

describe("phone segmented controls never split a word (#803)", () => {
  for (const platform of platforms)
    for (const [where, said] of controls)
      for (const width of widths)
        for (const scale of scales)
          it(`${where} on ${platform} at ${scale}× in ${width}pt`, () => {
            const drawn = settle(
              world(platform, scale, width),
              "asset-types/ui.tsx",
              "Segments",
              {
                choices: said.map((label) => ({ value: label, label })),
                value: said[0],
                onChange: () => {},
              },
            );
            for (const { label, box } of labels(drawn, said))
              assert.deepEqual(
                splitWords(
                  scale,
                  label,
                  tokens.nativeType[platform].body.size,
                  box.width,
                ),
                [],
                `${label} in ${box.width.toFixed(1)}pt`,
              );
          });

  for (const platform of platforms)
    for (const scale of scales)
      it(`first-run Units on ${platform} at ${scale}× in 288pt`, () => {
        const drawn = settle(
          world(platform, scale, 288),
          "auth/ui.tsx",
          "SegmentedField",
          {
            label: "Units",
            choices: units.map((label) => ({ value: label, label })),
            value: units[0],
            onChange: () => {},
          },
        );
        for (const { label, box } of labels(drawn, units))
          assert.deepEqual(
            splitWords(
              scale,
              label,
              tokens.phoneType[platform].fact.fontSize,
              box.width,
            ),
            [],
            `${label} in ${box.width.toFixed(1)}pt`,
          );
      });

  it("keeps People · 7 and Roles side by side at standard size", () => {
    const drawn = settle(
      world("ios", 1, 361),
      "asset-types/ui.tsx",
      "Segments",
      {
        choices: controls[0][1].map((label) => ({ value: label, label })),
        value: "People · 7",
        onChange: () => {},
      },
    );
    const [a, b] = labels(drawn, controls[0][1]);
    assert.ok(a && b);
    assert.ok(Math.abs(a.box.y - b.box.y) < 1, "one row");
    assert.ok(b.box.x > a.box.x, "Roles after People");
  });

  it("stacks People · 7 above Roles when People can't fit its half", () => {
    const drawn = settle(
      world("ios", 3.12, 288),
      "asset-types/ui.tsx",
      "Segments",
      {
        choices: controls[0][1].map((label) => ({ value: label, label })),
        value: "People · 7",
        onChange: () => {},
      },
    );
    const [a, b] = labels(drawn, controls[0][1]);
    assert.ok(a && b);
    assert.ok(b.box.y >= a.box.y + a.box.height, "Roles below People");
    // Both choices are still there, each a full-width row.
    const presses = drawn.parts.filter((p) => p.type === "Press");
    assert.equal(presses.length, 2);
  });

  // Android laid the stacked choices out as All, Routes / Asset PMs, with an
  // empty row below: a column that may wrap moved its last choice up.
  it("keeps stacked choices in one column on Android (#1363)", () => {
    const said = ["All", "Asset PMs", "Routes"];
    const drawn = settle(
      world("android", 2, 379.4),
      "asset-types/ui.tsx",
      "Segments",
      {
        choices: said.map((label) => ({ value: label, label })),
        value: "All",
        onChange: () => {},
        stackLarge: true,
      },
    );
    const boxes = labels(drawn, said).map(({ box }) => box);
    assert.equal(new Set(boxes.map((box) => box.x)).size, 1, "one column");
    for (const [i, box] of boxes.slice(1).entries())
      assert.ok(box.y > (boxes[i]?.y ?? 0), `${said[i + 1]} below ${said[i]}`);
    const group = drawn.parts.find(
      (p) => p.props.accessibilityRole === "radiogroup",
    );
    assert.equal(
      Object.assign({}, ...[group?.props.style].flat(9)).flexWrap,
      "nowrap",
    );
  });
});
