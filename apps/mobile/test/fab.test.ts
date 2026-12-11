import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { humTheme } from "../../../packages/tokens/src/theme.ts";
import { fabFill } from "../src/shell/fab.ts";

describe("the add + and Flag equipment FAB (#857, #858)", () => {
  for (const scheme of ["light", "dark"] as const) {
    it(`${scheme}: brand violet with a white label that reads at 4.5:1`, () => {
      const colors = humTheme[scheme];
      const { bg, fg } = fabFill(colors);
      assert.equal(bg, colors.brandViolet);
      assert.equal(fg.toUpperCase(), "#FFFFFF");
      assert.ok(contrastRatio(fg, bg) >= 4.5, `${fg} on ${bg}`);
    });
  }
});
