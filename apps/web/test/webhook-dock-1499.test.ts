import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  dockStays,
  keepFocusAboveDock,
  returnToDock,
  shareHeadHeight,
  underDock,
  watchDock,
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
      () => true,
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

describe("a send from the webhook log dock that loses its button", () => {
  const real = {
    document: globalThis.document,
    ResizeObserver: globalThis.ResizeObserver,
  };
  afterEach(() => void Object.assign(globalThis, real));

  /** A dock with `Send again` and, once a reply is lost, `Try again`. */
  function scene({ inFlow = false, height = 57 } = {}) {
    const moves: string[] = [];
    const heard = new Map<string, (event: { target: unknown }) => void>();
    const page = { body: {}, activeElement: null as unknown };
    const view = { top: 0, bottom: 280 };
    const place = { top: 200, bottom: 232 };
    const control = (name: string) => ({
      disabled: false,
      getBoundingClientRect: () => place,
      matches(what: string) {
        return what === ":disabled" && this.disabled;
      },
      focus() {
        page.activeElement = this;
        moves.push(`focus ${name}`);
      },
      scrollIntoView: () => void moves.push(`show ${name}`),
    });
    const send = control("send");
    const again = control("again");
    const elsewhere = control("elsewhere");
    const now = { settle: null as unknown, height, inFlow };
    const dock = {
      ...control("dock"),
      get offsetHeight() {
        return now.height;
      },
      contains: (what: unknown) =>
        what === dock || what === send || what === again,
      querySelector: () => now.settle,
      classList: {
        contains: () => now.inFlow,
        toggle: (_: string, on: boolean) => {
          now.inFlow = on;
        },
      },
      closest: () => ({ getBoundingClientRect: () => view }),
    };
    let resized = () => {};
    Object.assign(globalThis, {
      document: Object.assign(page, {
        addEventListener: (
          kind: string,
          run: (event: { target: unknown }) => void,
        ) => heard.set(kind, run),
        removeEventListener: (kind: string) => heard.delete(kind),
      }),
      ResizeObserver: class {
        constructor(run: () => void) {
          resized = run;
        }
        observe() {}
        disconnect() {}
      },
    });
    const element = dock as unknown as HTMLElement;
    return {
      ...{ page, send, again, elsewhere, dock, element, now, moves, heard },
      place,
      grow(to: number) {
        now.height = to;
        resized();
      },
    };
  }

  it("moves from the button the lost reply switched off to Try again", () => {
    const { page, send, again, element, now, moves } = scene();
    // Before the browser drops it, focus is still on the switched-off button.
    page.activeElement = send;
    send.disabled = true;
    now.settle = again;
    returnToDock(element, { shown: true });
    assert.equal(page.activeElement, again);
    assert.deepEqual(moves, ["focus again"], "a dock in view scrolls nothing");
  });

  it("waits on the dock while the retry is on its way, never on Send again", () => {
    const { page, dock, again, element, now } = scene();
    page.activeElement = page.body;
    returnToDock(element, { shown: true });
    assert.equal(page.activeElement, dock);
    now.settle = again;
    returnToDock(element, { shown: true });
    assert.equal(page.activeElement, again, "lost once more");
  });

  it("leaves focus that still has a place", () => {
    const { page, send, again, elsewhere, element, now, moves } = scene();
    now.settle = again;
    for (const at of [send, elsewhere]) {
      page.activeElement = at;
      returnToDock(element, { shown: true });
      assert.equal(page.activeElement, at);
    }
    assert.deepEqual(moves, []);
  });

  it("takes the page along when a dock with focus stops sticking", () => {
    const { page, again, elsewhere, element, moves, grow } = scene();
    const list = {
      clientHeight: 280,
      contains: () => true,
      style: { setProperty() {}, removeProperty() {} },
    };
    page.activeElement = again;
    let shown = true;
    const stop = keepFocusAboveDock(
      list as unknown as HTMLElement,
      element,
      () => shown,
    );
    assert.deepEqual(moves, []);
    grow(211);
    assert.deepEqual(moves, ["show dock", "show again"]);
    page.activeElement = elsewhere;
    grow(230);
    assert.equal(moves.length, 2, "someone elsewhere isn't moved");
    page.activeElement = again;
    shown = false;
    grow(240);
    assert.equal(moves.length, 2, "nor someone who scrolled away from it");
    stop();
  });

  it("counts a person as in the dock until focus or a press goes elsewhere", () => {
    const { send, elsewhere, element, heard } = scene();
    const watch = watchDock(() => element);
    assert.equal(watch.inside(), false);
    for (const kind of ["focusin", "pointerdown"]) {
      heard.get(kind)?.({ target: send });
      assert.equal(watch.inside(), true);
      heard.get(kind)?.({ target: elsewhere });
      assert.equal(watch.inside(), false);
    }
    watch.stop();
    assert.equal(heard.size, 0);
  });

  it("hands focus on without moving a page scrolled away from the dock", () => {
    const { page, again, dock, element, now, moves, heard, place } = scene({
      inFlow: true,
    });
    const watch = watchDock(() => element);
    now.settle = again;
    page.activeElement = again;
    heard.get("focusin")?.({ target: again });
    assert.equal(watch.shown, true);
    Object.assign(place, { top: 9000, bottom: 9032 });
    heard.get("scroll")?.({ target: page });
    assert.equal(watch.shown, false);
    // The connection drops, then comes back.
    now.settle = null;
    again.disabled = true;
    returnToDock(element, watch);
    assert.equal(page.activeElement, dock);
    now.settle = again;
    again.disabled = false;
    returnToDock(element, watch);
    assert.equal(page.activeElement, again);
    assert.deepEqual(moves, ["focus dock", "focus again"]);
    // Pressing it from there is asking for the answer.
    heard.get("click")?.({ target: again });
    now.settle = null;
    again.disabled = true;
    returnToDock(element, watch);
    assert.deepEqual(moves.slice(2), ["focus dock", "show dock", "show dock"]);
    watch.stop();
  });
});
