import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type HomeDrag, useHomeDrag } from "../src/home/home-drag.ts";
import { type Drawn, mount, one, unmountAll } from "./drive-component.ts";

const globals = globalThis as Record<string, unknown>;
const stand = {
  matchMedia: () => ({ matches: true }),
  requestAnimationFrame: () => 1,
  cancelAnimationFrame: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
};
const real = Object.fromEntries(
  Object.keys(stand).map((name) => [name, globals[name]]),
);

describe("a widget in hand", () => {
  beforeEach(() => Object.assign(globals, stand));
  afterEach(() => {
    unmountAll();
    Object.assign(globals, real);
  });

  /** Two widgets under each other, each 100px high, with the first picked up. */
  function pickUp() {
    const dropped: HomeDrag[] = [];
    const widget = (id: string, top: number) => {
      const box = { left: 0, right: 100, top, bottom: top + 100 };
      const getBoundingClientRect = () => box;
      return {
        dataset: { homeWidget: id },
        firstElementChild: {
          style: { transform: "" },
          getAnimations: () => [],
          getBoundingClientRect,
        },
        getBoundingClientRect,
      };
    };
    const widgets = [widget("a", 0), widget("b", 100)];
    const board = {
      querySelectorAll: () => widgets,
      closest: () => null,
      setPointerCapture: () => {},
    };
    const page = mount(() => {
      const props = useHomeDrag({ current: board as never }, (drag) =>
        dropped.push(drag),
      );
      return { type: "div", props };
    }, {});
    const now = () => one(page.tree(), "div").props as Drawn["props"];
    const event = (x: number, y: number, target: unknown = board) => ({
      pointerId: 7,
      button: 0,
      isPrimary: true,
      clientX: x,
      clientY: y,
      target,
      currentTarget: board,
    });
    now().take(
      { ...event(10, 10), currentTarget: { closest: () => widgets[0] } },
      "a",
    );
    return { dropped, now, event };
  }

  it("goes back when the pointer is taken from the page", () => {
    const { dropped, now, event } = pickUp();
    now().board.onPointerMove(event(10, 150));
    assert.equal(now().drag?.id, "a");
    now().board.onLostPointerCapture(event(10, 150));
    assert.equal(now().drag, null);
    now().board.onPointerMove(event(10, 160));
    assert.equal(now().drag, null);
    assert.deepEqual(dropped, []);
  });

  it("stays in hand when its own handle gives the pointer to the page", () => {
    const { now, event } = pickUp();
    now().board.onPointerMove(event(10, 150));
    now().board.onLostPointerCapture(event(10, 150, { handle: true }));
    assert.equal(now().drag?.id, "a");
  });

  it("is dropped once: letting go also lets go of the pointer", () => {
    const { dropped, now, event } = pickUp();
    now().board.onPointerMove(event(10, 30));
    now().board.onPointerMove(event(10, 150));
    now().board.onPointerUp(event(10, 150));
    now().board.onLostPointerCapture(event(10, 150));
    assert.equal(now().drag, null);
    assert.deepEqual(dropped, [{ id: "a", over: ["b"] }]);
  });
});
