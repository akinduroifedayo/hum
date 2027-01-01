import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { watchPresses } from "../src/reports/whole-press.ts";

// A press that an answer lands in the middle of (#1707, #1786).

/** A control on the page: what it is, the dates it is for, if it is locked. */
class Control {
  name: string;
  dates: string | null;
  locked = false;
  constructor(name: string, dates: string | null = "1 Dec to 31 Dec") {
    this.name = name;
    this.dates = dates;
  }
  closest(what: string) {
    if (what !== "[data-of]") return this;
    return this.dates === null ? null : { dataset: { of: this.dates } };
  }
  matches() {
    return this.locked;
  }
}
/** Words, or blank space. */
const PLAIN = { closest: () => null };

let page = new EventTarget();
let stop = () => {};
beforeEach(() => {
  page = new EventTarget();
  stop = watchPresses(page);
});
afterEach(() => stop());

/** Whether the control hears of it. */
function hears(type: string, target: unknown, more: object = {}): boolean {
  let heard = false;
  const listen = () => {
    heard = true;
  };
  page.addEventListener(type, listen, { once: true });
  const event = Object.assign(new Event(type, { cancelable: true }), more);
  Object.defineProperty(event, "target", { value: target });
  page.dispatchEvent(event);
  page.removeEventListener(type, listen);
  assert.equal(event.defaultPrevented, !heard, "the browser does as Hum does");
  return heard;
}
const down = (on: unknown, pointerId = 1, more = {}) =>
  hears("pointerdown", on, { pointerId, isPrimary: true, ...more });
const click = (on: unknown, pointerId: number | undefined = 1, detail = 1) =>
  hears("click", on, { pointerId, detail });
const key = (on: unknown, code: string, repeat = false) =>
  hears("keydown", on, { code, repeat });
const keyUp = (on: unknown, code: string) => hears("keyup", on, { code });

describe("A press an answer lands in the middle of (#1707)", () => {
  const finished = new Control("Finished");
  const returned = new Control("Returned");
  afterEach(() => {
    finished.dates = "1 Dec to 31 Dec";
    finished.locked = false;
  });
  const change = () => {
    finished.dates = "28 Dec to 31 Dec";
  };

  describe("by mouse, touch or pen", () => {
    it("counts on the control it began on", () => {
      down(finished);
      assert.ok(hears("mousedown", finished));
      assert.ok(click(finished));
    });
    it("counts when only the figure on it changed", () => {
      down(finished);
      finished.name = "Finished, 12";
      assert.ok(click(finished));
    });
    it("does nothing on a control that is there by then, nor gives it focus", () => {
      down(finished);
      assert.equal(hears("mousedown", returned), false);
      assert.equal(click(returned), false);
      // The next press is a new one.
      down(returned);
      assert.ok(hears("mousedown", returned));
      assert.ok(click(returned));
    });
    it("does nothing where it began on no control", () => {
      down(PLAIN);
      assert.equal(click(returned), false);
    });
    it("does nothing once the same control is for other dates", () => {
      down(finished);
      change();
      assert.equal(click(finished), false);
      // As for a part that presses itself when it hears of no click.
      assert.equal(click(finished, -1, 0), false);
      down(finished);
      assert.ok(click(finished));
    });
    it("does nothing where it began while the control was locked", () => {
      finished.locked = true;
      down(finished);
      finished.locked = false;
      assert.equal(click(finished), false);
    });
    it("leaves a press alone that lands on no control", () => {
      down(finished);
      assert.ok(hears("mousedown", PLAIN));
      assert.ok(click(PLAIN));
    });
    it("counts after one that was called off", () => {
      down(finished);
      hears("pointercancel", finished, { pointerId: 1 });
      assert.ok(click(returned, undefined));
    });
    it("lets a second finger be", () => {
      down(finished);
      down(returned, 2, { isPrimary: false });
      assert.ok(click(finished));
    });
  });

  describe("by a key", () => {
    for (const code of ["Enter", "NumpadEnter", "Space"])
      it(`counts on the control it began on, ${code}`, () => {
        assert.ok(key(finished, code));
        if (code === "Space") keyUp(finished, code);
        assert.ok(click(finished, -1, 0));
      });
    it("held, still presses the same control again", () => {
      key(finished, "Enter");
      assert.ok(click(finished, -1, 0));
      assert.ok(key(finished, "Enter", true));
      assert.ok(click(finished, -1, 0));
    });
    it("held, does nothing on what has focus by then", () => {
      key(finished, "Enter");
      click(finished, -1, 0);
      assert.equal(key(returned, "Enter", true), false);
      keyUp(returned, "Enter");
      assert.ok(key(returned, "Enter"));
    });
    it("held, does nothing once the same control is for other dates", () => {
      key(finished, "Enter");
      change();
      assert.equal(key(finished, "Enter", true), false);
    });
    it("held since another page, does nothing", () => {
      assert.equal(key(finished, "Enter", true), false);
    });
    it("of Space does nothing when its dates changed before it came up", () => {
      key(finished, "Space");
      change();
      keyUp(finished, "Space");
      assert.equal(click(finished, -1, 0), false);
    });
    it("leaves typing and every other key alone", () => {
      assert.ok(key(PLAIN, "Enter", true));
      assert.ok(key(returned, "ArrowDown", true));
      assert.ok(key(returned, "Tab", true));
    });
  });

  describe("with no beginning, as from a screen reader", () => {
    for (const [what, pointerId, detail] of [
      ["a plain one", -1, 0],
      ["one that counts as a press of the mouse", -1, 1],
      ["one that says nothing of a pointer", undefined, 1],
    ] as const)
      it(`counts, ${what}`, () => {
        assert.ok(click(returned, pointerId, detail));
        // Also after a press that let go elsewhere, or a key on another.
        if (pointerId === -1) {
          down(finished);
          assert.ok(click(returned, pointerId, detail));
        }
        key(finished, "Enter");
        click(finished, -1, 0);
        keyUp(finished, "Enter");
        change();
        assert.ok(click(finished, pointerId, detail));
      });
  });

  it("hears nothing once the page has gone", () => {
    stop();
    down(finished);
    assert.ok(click(returned));
  });
});
