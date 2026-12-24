import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { quickViewPlace } from "../src/shell/quick-view-place.ts";

// #1359: a shift with its work drawn in it can be taller than the room over or
// under it. Its quick view, the only place with every job, was squeezed there to
// 140px or run off the top of the window.

const px = (value: string) => Number.parseFloat(value);

/** What of the panel is on the screen when it is full of work. */
function shown(
  button: { top: number; bottom: number; left: number; right: number },
  window: { width: number; height: number },
) {
  const place = quickViewPlace(button, window);
  const height = px(place.maxHeight);
  const top =
    place.top === "auto"
      ? window.height - px(place.bottom) - height
      : px(place.top);
  const left = px(place.left);
  return { top, bottom: top + height, left, right: left + px(place.width) };
}

const windows = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
];

describe("where a quick view opens (#1359)", () => {
  it("shows a tall shift's work in full reach at every place in the grid", () => {
    for (const window of windows)
      for (let top = -120; top <= window.height - 200; top += 20)
        for (let left = 200; left <= window.width - 100; left += 50) {
          const at = shown(
            { top, bottom: top + 460, left, right: left + 100 },
            window,
          );
          const where = `${window.width} wide, shift at ${left}, ${top}`;
          assert.ok(at.top >= 0 && at.bottom <= window.height, where);
          assert.ok(at.left >= 0 && at.right <= window.width, where);
          assert.ok(at.bottom - at.top >= 340, where);
        }
  });

  it("keeps a small button's panel right under or over it", () => {
    const window = { width: 1440, height: 900 };
    const button = { left: 100, right: 220 };
    const under = quickViewPlace({ ...button, top: 200, bottom: 232 }, window);
    assert.equal(under.top, "238px");
    assert.equal(under.left, "100px");
    const over = quickViewPlace({ ...button, top: 800, bottom: 832 }, window);
    assert.equal(over.top, "auto");
    assert.equal(over.bottom, "106px");
  });
});
