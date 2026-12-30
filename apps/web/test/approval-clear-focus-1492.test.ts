import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { mount, unmountAll } from "./drive-component.ts";

// Keyboard focus on an approval stays clear of the foot and a pushed item's
// head (#1492). The boxes are stand-ins; a browser proves the scrolling.

const { useClearFocus } = await import("../src/conflicts/useClearFocus.ts");

let resized = () => {};
let watched: unknown[] = [];
class Watch {
  constructor(tell: () => void) {
    resized = tell;
  }
  observe(node: unknown) {
    watched.push(node);
  }
  disconnect() {
    watched = [];
  }
}

function sheet() {
  const vars = new Map<string, string>();
  const link = {
    top: 700,
    scrolls: [] as unknown[],
    getBoundingClientRect() {
      return { top: this.top, bottom: this.top + 32 };
    },
    scrollIntoView(how: unknown) {
      this.scrolls.push(how);
    },
  };
  const part = (offsetHeight: number) => ({
    offsetHeight,
    position: "sticky",
    contains: (at: unknown) => at === held,
  });
  /** What of the head or the foot has the focus, when it isn't in the item. */
  let held: unknown = null;
  const head = part(60);
  const foot = part(57);
  const work = { offsetHeight: 1000 };
  const page: { focused: typeof link | null } = { focused: null };
  const main = Object.assign(new EventTarget(), {
    style: {
      setProperty: (name: string, value: string) => vars.set(name, value),
    },
    getBoundingClientRect: () => ({ top: 50, bottom: 900 }),
    querySelector: (name: string) =>
      ({
        ".inbox-pushed-head": head,
        ".apv-foot": foot,
        ".inbox-work": work,
        ":focus-visible": page.focused,
      })[name] ?? null,
  });
  const hold = () => {
    held = link;
  };
  return { main, vars, link, head, foot, work, page, hold };
}
const open = (main: EventTarget) =>
  mount(() => {
    useClearFocus({ current: main as HTMLElement }, true, "detail");
    return null;
  }, {}).tree();

beforeEach(() => {
  Object.assign(globalThis, {
    ResizeObserver: Watch,
    getComputedStyle: (node: unknown) => node,
  });
});
afterEach(() => {
  mock.restoreAll();
  unmountAll();
  Reflect.deleteProperty(globalThis, "ResizeObserver");
  Reflect.deleteProperty(globalThis, "getComputedStyle");
});

describe("keyboard focus on an approval", () => {
  it("has room for the head and the foot, at the height each has now", () => {
    const { main, vars, head, foot, work } = sheet();
    open(main);
    assert.deepEqual(watched, [main, head, work, foot]);
    assert.deepEqual(
      [...vars],
      [
        ["--apv-head", "60px"],
        ["--apv-foot", "57px"],
      ],
    );
    foot.offsetHeight = 182;
    resized();
    assert.equal(vars.get("--apv-foot"), "182px");
    unmountAll();
    assert.deepEqual(watched, []);
  });

  it("comes back into view when the page moves it under the foot", () => {
    const { main, link, page } = sheet();
    open(main);
    page.focused = link;
    main.dispatchEvent(new Event("focusin"));
    link.top = 850;
    resized();
    assert.deepEqual(link.scrolls, [{ block: "nearest" }]);
  });

  // A short window lets the head, the foot and Ask Hum's row scroll away.
  it("comes back on a button of the foot that a smaller window let scroll", () => {
    const { main, link, page, foot, hold } = sheet();
    open(main);
    hold();
    page.focused = link;
    link.top = 860;
    main.dispatchEvent(new Event("focusin"));
    foot.position = "static";
    link.top = 1500;
    resized();
    assert.deepEqual(link.scrolls, [{ block: "nearest" }]);
    link.top = 860;
    main.dispatchEvent(new Event("scroll"));
    link.top = 1500;
    main.dispatchEvent(new Event("scroll"));
    resized();
    assert.equal(link.scrolls.length, 1, "not once the person scrolled away");
  });

  // Zoomed, the browser can bring it back to a fraction of a pixel past the edge.
  it("comes back at every step of a zoom", () => {
    for (const edge of [868.06, 109.94]) {
      const { main, link, page, foot } = sheet();
      foot.position = "static";
      open(main);
      page.focused = link;
      main.dispatchEvent(new Event("focusin"));
      for (const step of [1, 2, 3]) {
        link.top = 1500;
        resized();
        assert.equal(link.scrolls.length, step);
        link.top = edge;
        main.dispatchEvent(new Event("scroll"));
      }
      // Two pixels is the person's own scrolling.
      link.top = 870;
      main.dispatchEvent(new Event("scroll"));
      resized();
      assert.equal(link.scrolls.length, 3);
      unmountAll();
    }
  });

  it("counts as in view beside a foot that scrolls with the page", () => {
    const { main, link, page, foot } = sheet();
    foot.position = "static";
    open(main);
    page.focused = link;
    link.top = 860;
    main.dispatchEvent(new Event("focusin"));
    link.top = 950;
    resized();
    assert.equal(link.scrolls.length, 1);
  });

  it("stays where it is once the person scrolled away, or used a pointer", () => {
    const { main, link, page } = sheet();
    open(main);
    page.focused = link;
    main.dispatchEvent(new Event("focusin"));
    link.top = 1200;
    main.dispatchEvent(new Event("scroll"));
    resized();
    link.top = 700;
    page.focused = null;
    main.dispatchEvent(new Event("focusin"));
    link.top = 850;
    resized();
    assert.deepEqual(link.scrolls, []);
  });

  // Holding the page still as words above change, the browser scrolls before
  // the new sizes are told.
  const pageScrolls = (
    { main, link, foot, work }: ReturnType<typeof sheet>,
    ms = 1000,
  ) => {
    work.offsetHeight = 1080;
    foot.offsetHeight = 182;
    link.top = 700;
    tell(main, "scroll", ms);
    resized();
  };
  /** The page gets to an event at `ms`. */
  const tell = (main: EventTarget, type: string, ms: number, over = {}) => {
    mock.method(performance, "now", () => ms);
    main.dispatchEvent(Object.assign(new Event(type), over));
  };
  const focusOn = ({ main, link, page }: ReturnType<typeof sheet>) => {
    open(main);
    page.focused = link;
    main.dispatchEvent(new Event("focusin"));
  };

  it("comes back when the page itself scrolled as the foot grew", () => {
    const shown = sheet();
    focusOn(shown);
    pageScrolls(shown);
    assert.deepEqual(shown.link.scrolls, [{ block: "nearest" }]);
  });

  it("comes back after a zoom, by key or by wheel", () => {
    for (const type of ["keydown", "wheel"])
      for (const held of ["ctrlKey", "metaKey"]) {
        const shown = sheet();
        focusOn(shown);
        tell(shown.main, type, 990, { [held]: true });
        pageScrolls(shown);
        assert.equal(shown.link.scrolls.length, 1, `${held} ${type}`);
        unmountAll();
      }
  });

  it("stays where it is when the foot grows as the person scrolls away", () => {
    for (const type of ["wheel", "touchmove", "keydown"]) {
      const shown = sheet();
      focusOn(shown);
      tell(shown.main, type, 700);
      // It keeps moving for a while after the last push.
      tell(shown.main, "scroll", 900);
      pageScrolls(shown, 1100);
      assert.deepEqual(shown.link.scrolls, [], type);
      unmountAll();
    }
  });

  it("counts a Tab, or a push long over, as no scroll of theirs", () => {
    const tabbed = sheet();
    open(tabbed.main);
    tell(tabbed.main, "keydown", 990);
    tabbed.page.focused = tabbed.link;
    tabbed.main.dispatchEvent(new Event("focusin"));
    pageScrolls(tabbed);
    assert.equal(tabbed.link.scrolls.length, 1);
    unmountAll();
    const later = sheet();
    focusOn(later);
    tell(later.main, "wheel", 100);
    pageScrolls(later);
    assert.equal(later.link.scrolls.length, 1);
  });
});
