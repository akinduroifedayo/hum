import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { toastRoom } from "../src/shell/toast-room.ts";

// A toast on an approval lies over what scrolls, and off the controls of
// whatever is in front (#1492). The boxes are stand-ins; a browser proves the
// layout.

const globals = [
  "ResizeObserver",
  "MutationObserver",
  "getComputedStyle",
  "innerHeight",
  "requestAnimationFrame",
  "cancelAnimationFrame",
];
let resized = () => {};
let opened = () => {};
let watched: unknown[] = [];
let frames: (() => void)[] = [];
beforeEach(() => {
  watched = [];
  frames = [];
  Object.assign(globalThis, {
    ResizeObserver: class {
      constructor(tell: () => void) {
        resized = tell;
      }
      observe(node: unknown) {
        watched.push(node);
      }
      disconnect() {
        watched = [];
      }
    },
    MutationObserver: class {
      constructor(tell: () => void) {
        opened = tell;
      }
      observe() {}
      disconnect() {
        opened = () => {};
      }
    },
    getComputedStyle: (node: { position?: string }) => node,
    requestAnimationFrame: (run: () => void) => frames.push(run),
    cancelAnimationFrame: () => {},
  });
});
afterEach(() => {
  for (const name of globals) Reflect.deleteProperty(globalThis, name);
});

type Box = Record<string, unknown>;
const box = (top: number, bottom: number, more: Box = {}): Box => ({
  scrollTop: 0,
  offsetTop: top,
  offsetHeight: bottom - top,
  offsetParent: null,
  matches: () => false,
  closest: () => null,
  contains: () => false,
  getBoundingClientRect: () => ({
    top,
    bottom,
    left: 0,
    right: 360,
    height: bottom - top,
  }),
  ...more,
});
/** Something in front, with its own parts. */
const front = (top: number, bottom: number, dialog: boolean, parts: Box) =>
  box(top, bottom, {
    matches: () => dialog,
    querySelector: (name: string) => parts[name] ?? null,
  });

/** An approval between the 52px bar above and the 53px bar below. */
function page(height: number, parts: Record<string, Box | null>) {
  Object.assign(globalThis, { innerHeight: height });
  const vars = new Map<string, string>();
  const px = (name: string) => Number.parseFloat(vars.get(name) ?? "NaN");
  const region = {
    offsetHeight: 0,
    getBoundingClientRect: () => {
      const bottom = height - px("--toast-low");
      return {
        top: bottom - region.offsetHeight,
        bottom,
        left: 16,
        right: 344,
      };
    },
  };
  let focus = () => {};
  const inPanel = (name: string): Box | null => {
    const panel = parts[".ask-panel"] as { querySelector?: typeof inPanel };
    return panel?.querySelector?.(name) ?? null;
  };
  const shell = {
    style: {
      setProperty: (name: string, value: string) => vars.set(name, value),
      removeProperty: (name: string) => vars.delete(name),
    },
    querySelector: (name: string) =>
      name === ":scope > .shell-toast-region"
        ? region
        : (parts[name] ?? inPanel(name)),
  };
  const sheet = {
    scrollTop: 0,
    focused: null as Box | null,
    closest: () => shell,
    querySelector: () => sheet.focused,
    getBoundingClientRect: () => ({ top: 52, bottom: height - 53 }),
    addEventListener: (_: string, tell: () => void) => {
      focus = tell;
    },
    removeEventListener: () => {
      focus = () => {};
    },
  };
  return {
    vars,
    parts,
    region,
    sheet,
    /** The room a toast may fill, down the window. */
    room: () => {
      const bottom = height - px("--toast-low");
      return [bottom - px("--toast-most"), bottom];
    },
    toast(tall: number) {
      region.offsetHeight = tall;
      resized();
    },
    focus() {
      focus();
      for (const run of frames.splice(0)) run();
    },
    letGo: toastRoom(sheet as unknown as HTMLElement),
  };
}
const pinned = { position: "sticky" };
const tall = () =>
  page(844, {
    ".inbox-pushed-head": box(52, 112, pinned),
    ".apv-foot": box(682, 791, pinned),
  });

describe("a toast's place on an approval", () => {
  it("is over the page, above its buttons, with a row left in view", () => {
    const { room, vars, toast } = tall();
    assert.deepEqual(room(), [160, 678]);
    toast(96);
    assert.equal(vars.get("--toast-work"), "104px");
    assert.equal(vars.get("--toast-end"), "0px");
    toast(0);
    assert.equal(vars.get("--toast-work"), "0px");
  });

  it("is above Ask Hum's bar too, where that stands beside the buttons", () => {
    const { room } = page(844, {
      ".inbox-pushed-head": box(52, 112, pinned),
      ".apv-foot": box(682, 791, pinned),
      ".ask-frame:not(.is-docked) > .ask-pill": box(640, 694),
    });
    assert.equal(room()[1], 636);
  });

  it("keeps off the head on a page too short, whose buttons can scroll clear", () => {
    const { room, vars, toast } = page(225, {
      ".inbox-pushed-head": box(52, 112),
      ".apv-foot": box(900, 1009),
      ".apv-foot-actions": box(940, 996),
    });
    assert.deepEqual(room(), [116, 168]);
    toast(51);
    assert.equal(vars.get("--toast-end"), "59px");
    assert.equal(vars.get("--toast-work"), "0px");
  });

  it("is between Ask Hum's head and its question while that is open", () => {
    const at = tall();
    at.parts[".ask-panel"] = front(112, 791, false, {
      ".ask-head": box(113, 182),
      ".ask-form": box(684, 791),
      ".ask-composer": box(697, 753),
    });
    opened();
    assert.deepEqual(at.room(), [230, 680]);
    // The end of the answer scrolls out from under it.
    at.toast(76);
    assert.equal(at.vars.get("--toast-work"), "84px");
    assert.ok(watched.includes(at.parts[".ask-panel"]));
    at.parts[".ask-panel"] = null;
    opened();
    assert.deepEqual(at.room(), [160, 678]);
  });

  // The note under the question has no control, and the tabs below the panel do.
  it("is over the end of a short Ask Hum, which scrolls, and never the tabs", () => {
    const short = (height: number, question: number, foot = question - 65) =>
      page(height, {
        ".ask-panel": front(height - 253 > 0 ? 47 : 0, height - 53, false, {
          ".ask-head": box(1, 56),
          ".ask-form": box(foot, question + 40),
          ".ask-composer": box(foot + 9, question),
        }),
      });
    // Under the question where that much of the panel is left.
    const at = short(300, 197, 120);
    assert.deepEqual(at.room(), [201, 245]);
    at.toast(44);
    assert.equal(at.vars.get("--toast-end"), "0px");
    const panel = at.parts[".ask-panel"] as { querySelector(n: string): Box };
    assert.ok(watched.includes(panel.querySelector(".ask-form")));
    // 360 by 225, 320 by 180, and a long question the panel cuts off.
    for (const [height, question] of [
      [225, 137],
      [180, 137],
      [225, 195],
    ] as const) {
      const low = short(height, question, 72);
      assert.deepEqual(low.room(), [height - 97, height - 53]);
      low.toast(44);
      assert.equal(low.vars.get("--toast-end"), "52px");
    }
  });

  it("is above the Reject dialog, or under its Close on a short window", () => {
    const dialog = (top: number, bottom: number) =>
      front(top, bottom, true, {
        ".site-form-close": box(top + 9, top + 49),
        ".at-dialog-head": box(top + 1, top + 120),
      });
    const at = tall();
    at.parts["dialog[open]"] = dialog(437, 844);
    opened();
    assert.deepEqual(at.room(), [4, 433]);
    const short = page(390, { "dialog[open]": dialog(32, 390) });
    assert.deepEqual(short.room(), [85, 148]);
  });

  it("lets go when the approval does", () => {
    const { vars, letGo } = tall();
    letGo?.();
    assert.deepEqual([...vars], []);
    assert.deepEqual(watched, []);
  });

  it("is kept while an approval has its answer on screen", () => {
    const inbox = readFileSync(
      new URL("../src/conflicts/ApprovalsInbox.tsx", import.meta.url),
      "utf8",
    );
    assert.match(inbox, /answers \? toastRoom\(mainRef\.current\) : undefined/);
  });
});

describe("the page under a toast", () => {
  it("does not move as one comes and goes", () => {
    const { sheet, toast } = tall();
    sheet.scrollTop = 400;
    toast(96);
    toast(0);
    assert.equal(sheet.scrollTop, 400);
  });

  it("gives an open Ask Hum its scroll back as it leaves, and no sooner", () => {
    const scrolls: unknown[] = [];
    const question = { scrollIntoView: (how: unknown) => scrolls.push(how) };
    let focused: object | null = null;
    const answer = box(56, 72, { scrollTop: 30 });
    const parts: Record<string, Box> = {
      ".ask-head": box(1, 56),
      ".ask-body": answer,
      ".ask-form": box(72, 177),
      ".ask-composer": box(81, 137),
    };
    const panel = box(0, 127, {
      querySelector: (name: string) =>
        name === ".ask-form :focus" ? focused : (parts[name] ?? null),
    });
    const { toast, letGo } = page(180, { ".ask-panel": panel });
    panel.scrollTop = 9;
    resized();
    assert.equal(panel.scrollTop, 9, "no toast has come");
    toast(44);
    panel.scrollTop = 69;
    resized();
    assert.equal(panel.scrollTop, 69, "it is still there");
    toast(0);
    assert.equal(panel.scrollTop, 0);
    assert.deepEqual(scrolls, []);
    // Whoever is typing keeps the question in view.
    focused = question;
    toast(44);
    panel.scrollTop = 69;
    toast(0);
    assert.equal(panel.scrollTop, 0);
    assert.deepEqual(scrolls, [{ block: "nearest" }]);
    // The next page doesn't let Ask Hum scroll.
    toast(44);
    panel.scrollTop = 69;
    letGo?.();
    assert.equal(panel.scrollTop, 0);
    assert.equal(answer.scrollTop, 30, "the answer stays where it was");
  });

  it("scrolls an open Ask Hum's answer when it comes over focus there", () => {
    const answer = box(182, 684, { scrollTop: 0 });
    const button = box(620, 664, {
      closest: (name: string) => (name === ".ask-body" ? answer : null),
    });
    const parts: Record<string, Box> = {
      ".ask-head": box(113, 182),
      ".ask-body": answer,
      ".ask-form": box(684, 791),
      ".ask-composer": box(697, 753),
      ":focus-visible": button,
    };
    const panel = box(112, 791, {
      querySelector: (name: string) => parts[name] ?? null,
    });
    // The toast is from 604 to 680.
    page(844, { ".ask-panel": panel }).toast(76);
    assert.equal(answer.scrollTop, 64);
    assert.equal(panel.scrollTop, 0);
  });

  it("scrolls keyboard focus out from under it, and no other", () => {
    const { sheet, toast, focus } = tall();
    sheet.scrollTop = 400;
    sheet.focused = box(300, 332);
    toast(96);
    assert.equal(sheet.scrollTop, 400);
    // The toast is from 582 to 678.
    sheet.focused = box(600, 632);
    focus();
    assert.equal(sheet.scrollTop, 454);
  });
});
