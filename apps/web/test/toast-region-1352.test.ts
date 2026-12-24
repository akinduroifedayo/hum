import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { page as client } from "./client-root.ts";
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";

const { InToastRegion, ToastRegion } = await import(
  "../src/shell/ToastRegion.tsx"
);
const { UndoCard } = await import("../src/conflicts/UndoToast.tsx");
const { createRoot } = await import("react-dom/client");

/** The parts of the page the toast region reads and changes. */
class Box extends EventTarget {
  nodeType = 1;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  ownerDocument: unknown = client;
  parentNode: Box | null = null;
  children: Box[] = [];
  style = {};
  nodeName: string;
  tagName: string;
  textContent = "";
  shown = false;
  lifts = 0;
  playing: { finished: boolean; finish: () => void }[] = [];
  constructor(name: string) {
    super();
    this.nodeName = this.tagName = name.toUpperCase();
  }
  get isConnected(): boolean {
    return this === root || (this.parentNode?.isConnected ?? false);
  }
  setAttribute() {}
  removeAttribute() {}
  insertBefore(child: Box, before: Box | null) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    const at = before ? this.children.indexOf(before) : this.children.length;
    this.children.splice(at, 0, child);
    return child;
  }
  appendChild(child: Box) {
    return this.insertBefore(child, null);
  }
  removeChild(child: Box) {
    this.children = this.children.filter((other) => other !== child);
    child.parentNode = null;
    return child;
  }
  contains(other: Box | null): boolean {
    return other === this || this.children.some((c) => c.contains(other));
  }
  matches() {
    return this.shown;
  }
  hidePopover() {
    this.shown = false;
  }
  showPopover() {
    this.shown = true;
    this.lifts++;
    // A browser plays the entry again of everything it shows again.
    this.playing = this.children.map(() => {
      const entry = {
        finished: false,
        finish: () => {
          entry.finished = true;
        },
      };
      return entry;
    });
  }
  getAnimations() {
    return this.playing;
  }
}
const root = new Box("div");
const dialog = new Box("dialog");
let dialogs: Box[] = [];
let watch: (records: { type: string }[]) => void = () => {};
const globals = globalThis as Record<string, unknown>;
Object.assign(client, {
  createElement: (name: string) => new Box(name),
  createTextNode: (text: string) =>
    Object.assign(new Box("#text"), { nodeType: 3, textContent: text }),
  querySelectorAll: () => dialogs,
});
const had = {
  HTMLElement: globals.HTMLElement,
  observer: globals.MutationObserver,
};
globals.HTMLElement = Box;
globals.MutationObserver = class {
  constructor(changed: typeof watch) {
    watch = changed;
  }
  observe() {}
  disconnect() {}
};
after(() => {
  globals.HTMLElement = had.HTMLElement;
  globals.MutationObserver = had.observer;
});

const known = () => act(() => new Promise((done) => setTimeout(done, 120)));
const words = (region: Box | undefined) =>
  region?.children.map((toast) => toast.textContent);

describe("the toast region", () => {
  let app: Root;
  afterEach(() => act(async () => app.unmount()));

  /** `Undo` stands before `Saved` in the page, and appears after it. */
  const show = async () => {
    dialogs = [];
    root.appendChild(dialog);
    app = createRoot(root as unknown as Element);
    const draw = (undo: boolean) =>
      act(async () =>
        app.render([
          createElement(ToastRegion, { key: "region" }),
          undo
            ? createElement(
                InToastRegion,
                { key: "undo", children: null },
                createElement("p", null, "Undo"),
              )
            : null,
          createElement(
            InToastRegion,
            { key: "saved", children: null },
            createElement("p", null, "Saved"),
          ),
        ]),
      );
    await draw(false);
    await known();
    await draw(true);
    const inPage = root.children.find((c) => c !== dialog);
    return inPage as Box;
  };
  const setDialog = async (open: boolean) => {
    dialogs = open ? [dialog] : [];
    await act(async () => watch([{ type: "attributes" }]));
    await known();
  };

  it("keeps toasts in the order they appeared when a dialog opens and closes", async () => {
    const inPage = await show();
    assert.deepEqual(words(inPage), ["Saved", "Undo"]);
    await setDialog(true);
    assert.deepEqual(words(inPage), []);
    assert.deepEqual(words(dialog.children[0]), ["Saved", "Undo"]);
    await setDialog(false);
    assert.deepEqual(words(inPage), ["Saved", "Undo"]);
  });

  it("rises over a popover opened later without playing its toasts' entry again", async () => {
    const inPage = await show();
    const { lifts } = inPage;
    const menu = Object.assign(new Box("div"), { matches: () => false });
    const opened = Object.defineProperty(
      Object.assign(new Event("toggle"), { newState: "open" }),
      "target",
      { value: menu },
    );
    client.dispatchEvent(opened);
    assert.equal(inPage.lifts, lifts + 1);
    assert.deepEqual(
      inPage.playing.map((entry) => entry.finished),
      [true, true],
    );
  });
});

describe("an Undo toast", () => {
  afterEach(unmountAll);

  const drawn = () => {
    const holds: [string, boolean][] = [];
    const card = mount(UndoCard as unknown as Drawn["type"], {
      text: "Rejected Plant Copilot’s proposal",
      onUndo: () => {},
      onHold: (hold: string, on: boolean) => holds.push([hold, on]),
    });
    const on = () => elements(card.tree())[0]?.props;
    return { holds, on };
  };

  it("lets its time run again when it goes from under the pointer", () => {
    const { holds, on } = drawn();
    on()?.onMouseEnter();
    assert.deepEqual(holds, [["hover", true]]);
    unmountAll();
    // The choice's row holds the same time, so its focus isn't let go here.
    assert.deepEqual(holds.slice(1), [["hover", false]]);
  });

  it("lets go of nothing when neither the pointer nor the focus is on it", () => {
    const { holds, on } = drawn();
    on()?.onMouseEnter();
    on()?.onMouseLeave();
    unmountAll();
    assert.deepEqual(holds, [
      ["hover", true],
      ["hover", false],
    ]);
  });
});
