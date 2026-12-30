import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  dockStays,
  keepFocusAboveDock,
  returnToDock,
  shareHeadHeight,
  showDock,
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
    const control = (name: string) => ({
      disabled: false,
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
      getBoundingClientRect: () => ({ top: 0, bottom: 0 }),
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
    returnToDock(element);
    assert.equal(page.activeElement, again);
    assert.deepEqual(moves, ["focus again"], "a dock in view scrolls nothing");
  });

  it("waits on the dock while the retry is on its way, never on Send again", () => {
    const { page, dock, again, element, now } = scene();
    page.activeElement = page.body;
    returnToDock(element);
    assert.equal(page.activeElement, dock);
    now.settle = again;
    returnToDock(element);
    assert.equal(page.activeElement, again, "lost once more");
  });

  it("leaves focus that still has a place", () => {
    const { page, send, again, elsewhere, element, now, moves } = scene();
    now.settle = again;
    for (const at of [send, elsewhere]) {
      page.activeElement = at;
      returnToDock(element);
      assert.equal(page.activeElement, at);
    }
    assert.deepEqual(moves, []);
  });

  it("leaves the page alone when a dock with focus stops or starts sticking", () => {
    const { page, dock, again, element, now, moves, grow } = scene();
    const list = {
      clientHeight: 280,
      contains: () => true,
      style: { setProperty() {}, removeProperty() {} },
    };
    page.activeElement = again;
    now.settle = again;
    const sheet = list as unknown as HTMLElement;
    const stop = keepFocusAboveDock(sheet, element);
    // The connection drops: the dock grows and its button is switched off.
    now.settle = null;
    again.disabled = true;
    assert.equal(returnToDock(element), false);
    grow(211);
    assert.ok(now.inFlow);
    assert.equal(page.activeElement, dock);
    // It comes back.
    now.settle = again;
    again.disabled = false;
    assert.equal(returnToDock(element), true);
    grow(57);
    assert.ok(!now.inFlow);
    assert.equal(page.activeElement, again);
    assert.deepEqual(moves, ["focus dock", "focus again"]);
    stop();
  });

  it("brings a dock at the list's end into view only when asked", () => {
    const { page, again, elsewhere, element, now, moves } = scene();
    const list = {
      clientHeight: 280,
      style: { setProperty() {} },
    } as unknown as HTMLElement;
    page.activeElement = again;
    showDock(list, element);
    assert.deepEqual(moves, [], "one that sticks is in view already");
    // Not measured yet since it grew.
    now.height = 211;
    showDock(list, element);
    assert.deepEqual(moves, ["show dock", "show again"]);
    page.activeElement = elsewhere;
    showDock(list, element);
    assert.equal(moves.length, 2, "someone elsewhere isn't moved");
  });

  it("follows the first usable recovery button, even if the reply was lost offline", () => {
    const { page, send, dock, again, element, now, moves, heard } = scene({
      height: 276,
    });
    const list = {
      clientHeight: 195,
      style: { setProperty() {} },
    } as unknown as HTMLElement;
    const watch = watchDock(() => element);
    page.activeElement = send;
    heard.get("focusin")?.({ target: send });
    watch.pressed();
    send.disabled = true;
    const render = (online: boolean) => {
      now.settle = online ? again : null;
      again.disabled = !online;
      const answer = watch.answered("unknown", online);
      if (watch.inside() && returnToDock(element) && answer)
        showDock(list, element);
    };
    render(false);
    assert.equal(page.activeElement, dock);
    render(true);
    assert.equal(page.activeElement, again);
    assert.deepEqual(moves, [
      "focus dock",
      "focus again",
      "show dock",
      "show again",
    ]);
    // After scrolling back to read, neither a render nor another outage follows it.
    render(true);
    render(false);
    render(true);
    assert.deepEqual(moves.slice(4), ["focus dock", "focus again"]);
    watch.stop();
  });

  it("forgets a pending reveal when the person leaves, even if they return", () => {
    const { send, elsewhere, element, heard } = scene();
    const watch = watchDock(() => element);
    for (const kind of ["focusin", "pointerdown"]) {
      heard.get("focusin")?.({ target: send });
      watch.pressed();
      heard.get(kind)?.({ target: elsewhere });
      heard.get("focusin")?.({ target: send });
      assert.equal(watch.answered("unknown", true), false);
    }
    watch.stop();
  });

  it("takes one answer for each send pressed in the dock", () => {
    const { element } = scene();
    const watch = watchDock(() => element);
    assert.equal(watch.answered("unknown", true), false, "nothing was pressed");
    for (const _ of ["Send again", "Try again"]) {
      watch.pressed();
      assert.equal(watch.answered("sending", true), false, "still on its way");
      assert.equal(watch.answered("unknown", true), true);
      assert.equal(
        watch.answered("unknown", true),
        false,
        "the connection came back",
      );
    }
    watch.stop();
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
});
