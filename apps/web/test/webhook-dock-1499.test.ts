import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  dockStays,
  keepFocusAboveDock,
  shareHeadHeight,
  underDock,
} from "../src/webhooks/delivery/dock-room.ts";

describe("webhook log dock", () => {
  it("stays in view only while a row fits above it", () => {
    assert.equal(dockStays(535, 375), true);
    assert.equal(dockStays(345, 221), true);
    assert.equal(dockStays(79, 83), false);
    assert.equal(dockStays(279, 284), false);
  });

  it("covers a control it lies over, its ring included", () => {
    const dock = { top: 700, bottom: 757 };
    assert.equal(underDock({ top: 710, bottom: 730 }, dock), true);
    assert.equal(underDock({ top: 678, bottom: 698 }, dock), true);
    assert.equal(underDock({ top: 660, bottom: 680 }, dock), false);
    // Scrolled past, out of the page: nothing to bring back.
    assert.equal(underDock({ top: 900, bottom: 920 }, dock), false);
  });
});

describe("keyboard focus and the webhook log dock", () => {
  const real = {
    document: globalThis.document,
    ResizeObserver: globalThis.ResizeObserver,
  };
  afterEach(() => void Object.assign(globalThis, real));

  /** A page 800 high, its dock, and a control at `at` with or without a ring. */
  function scene(at: { top: number; bottom: number }, ring = true) {
    let resized = () => {};
    let height = 57;
    const scrolls: unknown[] = [];
    const room = new Map<string, string>();
    const classes = new Set<string>();
    const control = {
      matches: (what: string) => what === ":focus-visible" && ring,
      getBoundingClientRect: () => at,
      scrollIntoView: (how: unknown) => scrolls.push(how),
    };
    const page = {
      clientHeight: 800,
      contains: () => true,
      style: {
        setProperty: (name: string, value: string) => room.set(name, value),
        removeProperty: (name: string) => room.delete(name),
      },
    };
    const dock = {
      get offsetHeight() {
        return height;
      },
      contains: () => false,
      classList: {
        toggle: (name: string, on: boolean) =>
          on ? classes.add(name) : classes.delete(name),
      },
      getBoundingClientRect: () => ({ top: 800 - height, bottom: 800 }),
    };
    Object.assign(globalThis, {
      document: { activeElement: control },
      ResizeObserver: class {
        constructor(run: () => void) {
          resized = run;
        }
        observe() {}
        disconnect() {}
      },
    });
    const stop = keepFocusAboveDock(
      page as unknown as HTMLElement,
      dock as unknown as HTMLElement,
    );
    return {
      scrolls,
      classes,
      stop,
      room: () => room.get("--whlog-dock-height"),
      grow(to: number) {
        height = to;
        resized();
      },
    };
  }

  it("follows the dock's height and lets go of it", () => {
    const { room, grow, classes, stop } = scene({ top: 100, bottom: 120 });
    assert.equal(room(), "57px");
    grow(223);
    assert.equal(room(), "223px");
    grow(760);
    assert.equal(room(), "0px");
    assert.ok(classes.has("is-in-flow"));
    grow(57);
    assert.ok(!classes.has("is-in-flow"));
    stop();
    assert.equal(room(), undefined);
  });

  it("brings a focused control out only once the dock reaches it", () => {
    const { scrolls, grow } = scene({ top: 650, bottom: 670 });
    assert.equal(scrolls.length, 0);
    grow(223);
    assert.deepEqual(scrolls, [{ block: "nearest" }]);
  });

  it("moves nothing for a press", () => {
    const { scrolls, grow } = scene({ top: 650, bottom: 670 }, false);
    grow(223);
    assert.equal(scrolls.length, 0);
  });

  it("follows the column header's height, which text size changes", () => {
    let resized = () => {};
    Object.assign(globalThis, {
      ResizeObserver: class {
        constructor(run: () => void) {
          resized = run;
        }
        observe() {}
        disconnect() {}
      },
    });
    const room = new Map<string, string>();
    const page = {
      style: {
        setProperty: (name: string, value: string) => room.set(name, value),
        removeProperty: (name: string) => room.delete(name),
      },
    };
    const cell = { offsetHeight: 32, closest: () => page };
    const stop = shareHeadHeight(cell as unknown as HTMLElement);
    assert.equal(room.get("--whlog-head-height"), "32px");
    cell.offsetHeight = 48;
    resized();
    assert.equal(room.get("--whlog-head-height"), "48px");
    stop?.();
    assert.equal(room.size, 0);
  });
});
