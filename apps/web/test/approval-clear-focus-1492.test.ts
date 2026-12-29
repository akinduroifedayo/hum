import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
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
  const head = { offsetHeight: 60 };
  const foot = { offsetHeight: 57 };
  const work = {};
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
        ".apv-item :focus-visible": page.focused,
      })[name] ?? null,
  });
  return { main, vars, link, head, foot, work, page };
}
const open = (main: EventTarget) =>
  mount(() => {
    useClearFocus({ current: main as HTMLElement }, true, "detail");
    return null;
  }, {}).tree();

beforeEach(() => {
  Object.assign(globalThis, { ResizeObserver: Watch });
});
afterEach(() => {
  unmountAll();
  Reflect.deleteProperty(globalThis, "ResizeObserver");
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
});
