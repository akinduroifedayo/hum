import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linesAt } from "../src/shell/layout.ts";

/** React Native's iOS font scales: Large, XXXL, AX1 and AX5. */
const ios = { large: 1, xxxl: 1.353, ax1: 1.786, ax5: 3.571 };

describe("a clamped text at every text size (#242)", () => {
  it("lets a name clamped at normal sizes wrap from AX1 up", () => {
    const name = { normal: 2, large: "wrap" } as const;
    assert.equal(linesAt(name, ios.large), 2);
    assert.equal(linesAt(name, ios.xxxl), 2);
    assert.equal(linesAt(name, ios.ax1), undefined);
    assert.equal(linesAt(name, ios.ax5), undefined);
  });

  it("keeps a bar title or chip on its line at every size", () => {
    for (const scale of Object.values(ios))
      assert.equal(linesAt({ normal: 1, large: 1 }, scale), 1);
  });

  it("wraps at every size when nothing is clamped", () => {
    assert.equal(linesAt(undefined, ios.large), undefined);
    assert.equal(linesAt(undefined, ios.ax5), undefined);
  });
});
