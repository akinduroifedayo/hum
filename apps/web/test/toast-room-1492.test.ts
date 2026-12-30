import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { toastRoom } from "../src/shell/toast-room.ts";

// An approval's sheet gives up as much of its top as the toasts there take
// (#1492). The boxes are stand-ins; a browser proves the layout.

let resized = () => {};
let watched: unknown[] = [];
/** Whether the browser holds a scrolled page still by itself. */
let anchors = false;
beforeEach(() => {
  anchors = false;
  Object.assign(globalThis, { CSS: { supports: () => anchors } });
  globalThis.ResizeObserver = class {
    constructor(tell: () => void) {
      resized = tell;
    }
    observe(node: unknown) {
      watched.push(node);
    }
    disconnect() {
      watched = [];
    }
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  watched = [];
  Reflect.deleteProperty(globalThis, "ResizeObserver");
  Reflect.deleteProperty(globalThis, "CSS");
});

/** A sheet from 52 to 337, whose top edge is the strip, 8px over the toasts. */
function page() {
  const vars = new Map<string, string>();
  const region = { offsetHeight: 0 };
  const focus = {
    top: 0,
    scrolls: [] as unknown[],
    getBoundingClientRect() {
      return { top: this.top, bottom: this.top + 32 };
    },
    scrollIntoView(how: unknown) {
      this.scrolls.push(how);
    },
  };
  const shell = {
    style: {
      setProperty: (name: string, value: string) => vars.set(name, value),
      removeProperty: (name: string) => vars.delete(name),
    },
    querySelector: (name: string) =>
      name === ":scope > .shell-toast-region" ? region : null,
  };
  const sheet = {
    scrollTop: 0,
    focused: null as typeof focus | null,
    get clientTop() {
      const room = Number.parseFloat(vars.get("--toast-room") ?? "0");
      return room ? room + 8 : 0;
    },
    closest: () => shell,
    querySelector: () => sheet.focused,
    getBoundingClientRect: () => ({ top: 52, bottom: 337 }),
  };
  const toast = (height: number) => {
    region.offsetHeight = height;
    resized();
  };
  return { vars, region, sheet, focus, toast };
}
const open = (sheet: object) => toastRoom(sheet as HTMLElement);

describe("room for a toast on an approval", () => {
  it("is as tall as the toasts are now, however long their words", () => {
    const { vars, region, sheet, toast } = page();
    const letGo = open(sheet);
    assert.deepEqual(watched, [region]);
    assert.equal(vars.get("--toast-room"), "0px");
    for (const height of [96, 236, 0]) {
      toast(height);
      assert.equal(vars.get("--toast-room"), `${height}px`);
    }
    letGo?.();
    assert.deepEqual([...vars], []);
    assert.deepEqual(watched, []);
  });

  it("moves nothing on screen as a toast comes and goes", () => {
    const { sheet, toast } = page();
    open(sheet);
    sheet.scrollTop = 400;
    toast(96);
    assert.equal(sheet.scrollTop, 504);
    toast(0);
    assert.equal(sheet.scrollTop, 400);
  });

  it("leaves that to a browser that does it already", () => {
    anchors = true;
    const { sheet, toast } = page();
    open(sheet);
    sheet.scrollTop = 400;
    toast(96);
    assert.equal(sheet.scrollTop, 400);
  });

  it("leaves the top of the page in view", () => {
    const { sheet, toast } = page();
    open(sheet);
    toast(96);
    assert.equal(sheet.scrollTop, 0);
  });

  it("brings focus back into view, unless it was scrolled away", () => {
    const { sheet, focus, toast } = page();
    open(sheet);
    sheet.focused = focus;
    focus.top = 60;
    toast(96);
    assert.deepEqual(focus.scrolls, [{ block: "nearest" }]);
    focus.top = 500;
    toast(0);
    assert.equal(focus.scrolls.length, 1);
  });

  it("is kept while an approval has its answer on screen", () => {
    const inbox = readFileSync(
      new URL("../src/conflicts/ApprovalsInbox.tsx", import.meta.url),
      "utf8",
    );
    assert.match(inbox, /answers \? toastRoom\(mainRef\.current\) : undefined/);
  });
});
