import assert from "node:assert/strict";
import { it } from "node:test";
import { at } from "./phone-reports-1350-draw.ts";
import { h } from "./render-bar.ts";

it("the shell's look stays the same value until it changes", () => {
  const given: unknown[] = [];
  let fontScale = 1;
  let system = "light";
  const appearances = {
    light: { scheme: "light", colors: {} },
    dark: { scheme: "dark", colors: {} },
  };
  const draw = at(
    "shell/ui.tsx",
    "ShellProvider",
    {},
    {
      ShellContext: {
        Provider: ({
          value,
          children,
        }: {
          value: unknown;
          children: unknown;
        }) => {
          given.push(value);
          return children;
        },
      },
      TextScaleOverride: null,
      useContext: () => null,
      useHumAppearance: () => appearances[system as "light" | "dark"],
      useWindowDimensions: () => ({ fontScale }),
      phoneType: { android: {} },
    },
  );
  const next = () => {
    draw({ platform: "android", children: h("View", null) });
    return given.at(-1);
  };
  const first = next();
  assert.ok(first);
  assert.equal(next(), first, "a redraw reaches no text by itself");
  fontScale = 2;
  const large = next();
  assert.notEqual(large, first);
  system = "dark";
  assert.notEqual(next(), large);
});
