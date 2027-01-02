import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import type { ToastMessage } from "../src/shell/Toast.tsx";
import {
  eachToast,
  nextToast,
  noToasts,
  retellToast,
  sayToast,
  settleToasts,
  type ToastLine,
  toastWaited,
} from "../src/shell/toast-line.ts";
import { page as client } from "./client-root.ts";
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";

const { InToastRegion, ToastRegion } = await import(
  "../src/shell/ToastRegion.tsx"
);
const { staleProposalToast, Toast, toastFor } = await import(
  "../src/shell/Toast.tsx"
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
  style: Record<string, string> = {};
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
  attributes: Record<string, string> = {};
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  removeAttribute(name: string) {
    if (name === "style") this.style = {};
    delete this.attributes[name];
  }
  insertBefore(child: Box, before: Box | null) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    const at = before ? this.children.indexOf(before) : this.children.length;
    this.children.splice(at, 0, child);
    if (
      this.attributes.role === "status" &&
      child.attributes["aria-live"] !== "off"
    )
      read.push(textOf(child));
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
const textOf = (node: Box): string =>
  node.textContent || node.children.map(textOf).join(" ");
/** What a screen reader was given: words added to a live region. */
let read: string[] = [];
const root = new Box("div");
const dialog = new Box("dialog");
let dialogs: Box[] = [];
type Changed = (records: { type: string }[]) => void;
const watching = new Set<Changed>();
const watch: Changed = (records) => {
  for (const changed of watching) changed(records);
};
/** What is watched now, by either kind of observer. */
const watched: unknown[] = [];
const globals = globalThis as Record<string, unknown>;
Object.assign(client, {
  createElement: (name: string) => new Box(name),
  createElementNS: (_namespace: string, name: string) => new Box(name),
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
  constructor(changed: Changed) {
    this.changed = changed;
  }
  changed: Changed;
  nodes: unknown[] = [];
  observe(node: unknown) {
    this.nodes.push(node);
    watched.push(node);
    // Dialogs are watched from the document.
    if (node === client) watching.add(this.changed);
  }
  disconnect() {
    watching.delete(this.changed);
    for (const node of this.nodes) watched.splice(watched.indexOf(node), 1);
  }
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
  const show = async (inFlow = false) => {
    dialogs = [];
    root.appendChild(dialog);
    app = createRoot(root as unknown as Element);
    const draw = (undo: boolean) =>
      act(async () =>
        app.render([
          createElement(ToastRegion, { key: "region", inFlow }),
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
  it("keeps recovery feedback in the page layout, outside the popover layer", async () => {
    const region = await show(true);
    assert.deepEqual(words(region), ["Saved", "Undo"]);
    assert.equal(region.lifts, 0);
    assert.equal(region.attributes.popover, undefined);
    assert.equal(region.attributes["aria-live"], "polite");
  });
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

// #1735: Machine feeds asks for it with `onWait`. Its own dialogs sit in the
// page, and the shell's `Discard your changes?` sits beside the page.
describe("a toast that waits for a dialog it would lie on", () => {
  const page = new Box("main");
  /** Its ordinary place in a 320 x 300 window. */
  const rest = { top: 240, bottom: 284, left: 16, right: 304, height: 44 };
  const saved: ToastMessage = { id: 1, text: "Saved" };
  let app: Root;
  let listening: string[] = [];
  let given: number[] = [];
  let passed = 0;
  let waited = 0;
  let sizes: (() => void)[] = [];
  const real = {
    add: window.addEventListener,
    remove: window.removeEventListener,
    timeout: globalThis.setTimeout,
    now: performance.now,
  };
  beforeEach(() => {
    [listening, given, sizes, read] = [[], [], [], []];
    passed = waited = 0;
    Object.assign(Box.prototype, { getBoundingClientRect: () => rest });
    const Observer = globals.MutationObserver as new (run: Changed) => object;
    Object.assign(globals, {
      innerHeight: 300,
      ResizeObserver: class extends Observer {
        constructor(run: () => void) {
          super(run);
          sizes.push(run);
        }
      },
      // The time a toast is given is kept, not run.
      setTimeout: (run: () => void, ms: number) => {
        if (ms < 1000) return real.timeout(run, ms);
        given.push(ms);
        return 0;
      },
    });
    performance.now = () => real.now.call(performance) + passed;
    Object.assign(window, {
      addEventListener: (name: string, run: () => void) => {
        listening.push(name);
        real.add.call(window, name, run);
      },
      removeEventListener: (name: string, run: () => void) => {
        listening.splice(listening.indexOf(name), 1);
        real.remove.call(window, name, run);
      },
    });
    dialogs = [];
    root.appendChild(page);
    app = createRoot(root as unknown as Element);
  });
  afterEach(async () => {
    await act(async () => app.unmount());
    root.removeChild(page);
    Reflect.deleteProperty(Box.prototype, "getBoundingClientRect");
    window.addEventListener = real.add;
    window.removeEventListener = real.remove;
    globalThis.setTimeout = real.timeout;
    performance.now = real.now;
    for (const name of ["innerHeight", "ResizeObserver"])
      Reflect.deleteProperty(globals, name);
  });
  const onDone = () => {};
  const onWait = () => {
    waited++;
  };
  const draw = (message: ToastMessage | null, waits = true) =>
    act(async () =>
      app.render([
        createElement(ToastRegion, { key: "region" }),
        createElement(Toast, {
          key: "toast",
          message,
          onDone,
          ...(waits && { onWait }),
        }),
      ]),
    );
  /** Opens a dialog that starts `top` down the window and fills the rest. */
  const open = async (parent: Box, top: number) => {
    const over = Object.assign(new Box("dialog"), {
      offsetTop: top,
      offsetHeight: 300 - top,
      offsetLeft: 0,
      offsetWidth: 320,
    });
    parent.appendChild(over);
    dialogs = [...dialogs, over];
    await act(async () => watch([{ type: "attributes" }]));
    await known();
    return over;
  };
  const close = async (over: Box) => {
    over.parentNode?.removeChild(over);
    dialogs = dialogs.filter((other) => other !== over);
    await act(async () => watch([{ type: "attributes" }]));
    await known();
  };
  /** The words that show now, wherever they are. The hidden one isn't shown. */
  const showing = () => {
    const under = (node: Box): Box[] =>
      node.attributes.role === "status"
        ? node.children
        : node.children.flatMap(under);
    return under(root).map((card) => textOf(card).replace(/ Dismiss$/, ""));
  };

  for (const flow of ["fill", "move"])
    for (const [width, top, overlaps] of [
      [320, 246, true],
      [320, 170, false],
      [1280, 246, false],
    ] as const)
      it(`${flow} at ${width}px with warning at ${top}: ${overlaps ? "waits through dismissal" : "keeps ordinary timing"}`, async () => {
        await draw(null, false);
        const sheet = await open(page, 20);
        const warning = new Box("strong");
        warning.setAttribute("data-reservation-warning", flow);
        warning.setAttribute("tabindex", "-1");
        warning.textContent = "The other job will no longer be ready.";
        const left = width === 320 ? 24 : 480;
        Object.assign(warning, {
          getBoundingClientRect: () => ({
            left,
            right: left + 260,
            top,
            bottom: top + 26,
            height: 26,
            width: 260,
          }),
        });
        sheet.appendChild(warning);
        Object.assign(sheet, {
          querySelector: (selector: string) =>
            selector === "[data-reservation-warning]" ? warning : null,
        });
        await draw(saved, false);
        await known();
        assert.deepEqual(showing(), overlaps ? [] : ["Saved"]);
        assert.deepEqual(given, overlaps ? [] : [4000]);
        assert.equal(warning.isConnected, true);
        assert.equal(warning.attributes["aria-hidden"], undefined);
        if (overlaps) {
          passed += 60000;
          assert.deepEqual(read, []);
          await close(sheet);
          assert.deepEqual(showing(), ["Saved"]);
          assert.deepEqual(given, [4000]);
          assert.deepEqual(read, ["Saved Dismiss"]);
        } else await close(sheet);
      });

  for (const flow of ["fill", "move"])
    it(`${flow} resumes only the unused time after a clear notice takes its turn`, async () => {
      performance.now = () => passed;
      await draw(null, false);
      const sheet = await open(page, 20);
      let top = 170;
      const warning = Object.assign(new Box("strong"), {
        getBoundingClientRect: () => ({ ...rest, top, bottom: top + 26 }),
      });
      warning.setAttribute("data-reservation-warning", flow);
      sheet.appendChild(warning);
      Object.assign(sheet, {
        querySelector: (selector: string) =>
          selector === "[data-reservation-warning]" ? warning : null,
      });
      await draw(saved, false);
      assert.deepEqual(showing(), ["Saved"]);
      passed += 1500;
      top = 246;
      await act(async () => sizes.at(-1)?.());
      assert.deepEqual(showing(), []);
      top = 170;
      const other = {
        id: 2,
        text: "Ready",
        action: { label: "Open", run: onDone },
      };
      await draw(other, false);
      assert.deepEqual(given, [4000, 10000]);
      passed += 10000;
      await draw(saved, false);
      assert.deepEqual(showing(), []);
      passed += 60000;
      await close(sheet);
      assert.deepEqual(showing(), ["Saved"]);
      assert.deepEqual(given, [4000, 10000, 2500]);
      assert.equal(read.filter((words) => words === "Saved Dismiss").length, 1);
      await draw(null, false);
      await draw({ ...saved }, false);
      assert.equal(given.at(-1), 4000);
      assert.equal(read.filter((words) => words === "Saved Dismiss").length, 2);
    });

  for (const flow of ["fill", "move"])
    it(`removes a toast synchronously as scrolling exposes a ${flow} warning`, async () => {
      await draw(null, false);
      const sheet = await open(page, 20);
      let top = 170;
      const warning = Object.assign(new Box("strong"), {
        getBoundingClientRect: () => ({ ...rest, top, bottom: top + 24 }),
      });
      warning.setAttribute("data-reservation-warning", flow);
      sheet.appendChild(warning);
      Object.assign(sheet, { querySelector: () => warning });
      await draw(saved, false);
      assert.deepEqual(showing(), ["Saved"]);
      top = 245;
      await act(async () => {
        sheet.dispatchEvent(new Event("scroll"));
        assert.deepEqual(showing(), []);
      });
      await close(sheet);
      assert.deepEqual(showing(), ["Saved"]);
    });

  it("waits for a dialog in the page and the shell's beside it, then has its full time", async () => {
    await draw(null);
    const form = await open(page, 40);
    await draw(saved);
    await known();
    assert.deepEqual(showing(), []);
    assert.equal(waited, 1);
    // One dialog gives way to another, the shell's.
    const leave = await open(root, 80);
    await close(form);
    assert.deepEqual(showing(), []);
    passed += 60_000;
    assert.deepEqual(given, []);
    assert.deepEqual(read, []);
    await close(leave);
    assert.deepEqual(showing(), ["Saved"]);
    assert.deepEqual(given, [4000]);
    assert.deepEqual(read, ["Saved Dismiss"]);
  });

  it("steps back for a dialog that opens on it, keeps the time it had, and is read once", async () => {
    await draw(saved);
    await known();
    assert.deepEqual(showing(), ["Saved"]);
    passed += 1500;
    const over = await open(root, 40);
    assert.deepEqual(showing(), []);
    passed += 60_000;
    await close(over);
    assert.deepEqual(showing(), ["Saved"]);
    const [full, left] = given;
    assert.equal(full, 4000);
    assert.ok(left && left > 2000 && left <= 2500, `${left}`);
    assert.deepEqual(read, ["Saved Dismiss"]);
  });

  it("shows at once above a dialog with room, and doesn't come back when that comes and goes", async () => {
    await draw(null);
    const over = await open(page, 120);
    await draw(saved);
    assert.deepEqual(showing(), ["Saved"]);
    assert.deepEqual(given, [4000]);
    const region = over.children.at(-1) as Box;
    assert.equal(region.style.bottom, "188px");
    // A field's message makes the dialog taller, then goes.
    let painted: string[] = [];
    const grow = (top: number) =>
      act(async () => {
        Object.assign(over, { offsetTop: top, offsetHeight: 300 - top });
        for (const run of sizes) run();
        // The browser paints as soon as this returns.
        painted = showing();
      });
    await grow(50);
    assert.deepEqual(painted, []);
    assert.deepEqual(showing(), []);
    await grow(120);
    assert.deepEqual(showing(), []);
    assert.deepEqual(region.style, {});
    await close(over);
    assert.deepEqual(showing(), ["Saved"]);
    assert.deepEqual(read, ["Saved Dismiss"]);
  });

  it("says that a later one waits too, when the first is dropped under a dialog", async () => {
    await draw(null);
    const over = await open(page, 40);
    await draw(saved);
    assert.equal(waited, 1);
    await draw(null);
    await draw({ id: 2, text: "Added" });
    assert.equal(waited, 2);
    assert.deepEqual(showing(), []);
    await close(over);
    assert.deepEqual(showing(), ["Added"]);
    assert.deepEqual(read, ["Added Dismiss"]);
  });

  it("leaves nothing behind when the dialog closes or the page is left", async () => {
    await draw(saved);
    await known();
    const before = watched.length;
    await close(await open(root, 120));
    assert.equal(watched.length, before);
    assert.deepEqual(listening, []);
    const over = await open(root, 120);
    await draw(saved, false);
    assert.deepEqual(listening, []);
    assert.deepEqual((over.children.at(-1) as Box).style, {});
    await close(over);
  });

  it("changes nothing on every other page", async () => {
    await draw(saved, false);
    await known();
    const watchers = watched.length;
    const over = await open(root, 40);
    assert.deepEqual(showing(), ["Saved"]);
    const region = over.children.at(-1) as Box;
    assert.deepEqual(region.style, {});
    assert.equal(over.children.length, 1);
    assert.equal(watched.length, watchers);
    assert.deepEqual(listening, []);
    await close(over);
    // Read again where it moves to, as before.
    assert.deepEqual(read, Array(3).fill("Saved Dismiss"));
    const shell = readFileSync(
      new URL("../src/shell/Shell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(shell, /const toastsWait = settings === "machine-feeds";/);
    assert.match(shell, /onWait=\{toastsWait \? toastWaits : undefined\}/);
  });
});

describe("the shell's messages", () => {
  const texts = (line: ToastLine) =>
    [line.now, ...line.after].map((message) => message?.text ?? null);
  const say = (line: ToastLine, text: string, keeps = true) =>
    sayToast(line, { text }, keeps);

  it("keeps every message after one that had to wait, in order", () => {
    let line = toastWaited(say(noToasts, "Feed on."));
    line = say(say(line, "Signal saved."), "Feed removed.");
    assert.deepEqual(texts(line), [
      "Feed on.",
      "Signal saved.",
      "Feed removed.",
    ]);
    const ids = [line.now, ...line.after].map((message) => message?.id);
    assert.equal(new Set(ids).size, 3);
    // Still in order while the first ones show, one by one.
    line = say(nextToast(line), "Feed added.");
    assert.deepEqual(texts(line), [
      "Signal saved.",
      "Feed removed.",
      "Feed added.",
    ]);
    line = nextToast(nextToast(nextToast(line)));
    assert.deepEqual(texts(line), [null]);
    assert.equal(line.waited, false);
  });

  it("keeps an overlapping notice while a later clear one shows immediately", () => {
    const first = say(noToasts, "Long notice");
    const line = say(
      { ...first, covered: first.now?.id ?? null },
      "Short notice",
      false,
    );
    assert.deepEqual(texts(line), ["Short notice", "Long notice"]);
    assert.deepEqual(texts(nextToast(line)), ["Long notice"]);
  });

  it("has a new one take the place of the one that shows, as on every page", () => {
    const line = say(say(noToasts, "Saved"), "Saved again");
    assert.deepEqual(texts(line), ["Saved again"]);
    const waiting = say(toastWaited(line), "Then this");
    // Another page shows its own at once. What waited still follows.
    assert.deepEqual(texts(say(waiting, "Approved", false)), [
      "Approved",
      "Then this",
    ]);
  });

  // Two feeds can have the same name, so only the id says which one it is.
  const state = (
    line: ToastLine,
    is: "on" | "off",
    { id = "f1", site = "s1" } = {},
  ) =>
    sayToast(
      line,
      { text: `Line 3 is ${is}.`, about: { site, id, state: is } },
      true,
    );
  const now =
    (feeds: Record<string, string>, site = "s1") =>
    (line: ToastLine) =>
      settleToasts(line, site, (id, was) => feeds[id] === was);

  it("puts a feed's newer state in the place of the older one, wherever that is", () => {
    // Case A: it waited for a dialog, shows again, and the feed is turned off.
    const again = toastWaited(state(noToasts, "on"));
    assert.deepEqual(texts(state(again, "off")), ["Line 3 is off."]);
    const line = say(state(say(again, "Signal saved."), "on"), "Added.");
    const turned = state(state(line, "off"), "on");
    assert.deepEqual(texts(turned), [
      "Line 3 is on.",
      "Signal saved.",
      "Added.",
    ]);
    assert.notEqual(turned.now?.id, line.now?.id);
    // In the line, behind one that shows.
    const behind = state(toastWaited(say(noToasts, "Signal saved.")), "on");
    assert.deepEqual(texts(say(state(behind, "off"), "Added.")), [
      "Signal saved.",
      "Line 3 is off.",
      "Added.",
    ]);
  });

  it("drops a state that a read no longer finds, and nothing else", () => {
    // Case B: another Admin turned it off, or removed it.
    const line = say(
      state(toastWaited(say(noToasts, "Signal saved.")), "on"),
      "Added.",
    );
    assert.equal(now({ f1: "on" })(line), line);
    for (const feeds of [{ f1: "off" }, {}] as Record<string, string>[])
      assert.deepEqual(texts(now(feeds)(line)), ["Signal saved.", "Added."]);
    // This page has only one site's feeds.
    assert.equal(now({}, "s2")(line), line);
    const only = now({ f1: "off" })(toastWaited(state(noToasts, "on")));
    assert.deepEqual([texts(only), only.waited], [[null], false]);
  });

  it("tells two feeds with the same name apart", () => {
    const both = state(toastWaited(state(noToasts, "on")), "on", { id: "f2" });
    assert.deepEqual(texts(state(both, "off", { id: "f2" })), [
      "Line 3 is on.",
      "Line 3 is off.",
    ]);
    const left = now({ f1: "off", f2: "on" })(both);
    assert.equal(left.now?.about?.id, "f2");
    assert.deepEqual(left.after, []);
  });

  it("gives every other message its turn until the line is done", () => {
    // The one that waited shows again. A new one still doesn't cut it short.
    const line = say(toastWaited(say(noToasts, "Signal saved.")), "Added.");
    assert.deepEqual(texts(line), ["Signal saved.", "Added."]);
    const one = nextToast(line);
    assert.deepEqual(texts(say(one, "Removed.")), ["Added.", "Removed."]);
    // Then the next one takes its place at once again.
    const done = say(nextToast(one), "Renamed.");
    assert.deepEqual(texts(say(done, "Tested.")), ["Tested."]);
  });

  it("withholds each message meant for another site or role", () => {
    let line = toastWaited(
      sayToast(noToasts, { text: "A", access: "a" }, true),
    );
    line = say(line, "Everyone");
    const left = eachToast(line, (each) => toastFor(each, "b"));
    assert.deepEqual(texts(left), ["Everyone"]);
  });

  it("puts a proposal's late refusal in its own place, or takes it back", () => {
    const tell = (line: ToastLine, text: string | null, order: number) =>
      retellToast(
        line,
        (each) => each.staleProposal === "p1",
        (each) => staleProposalToast(each, "a", "p1", text, order),
        true,
      );
    const waiting = toastWaited(say(noToasts, "Feed on."));
    const late = say(tell(waiting, "Not approved.", 1), "Signal saved.");
    assert.deepEqual(texts(late), [
      "Feed on.",
      "Not approved.",
      "Signal saved.",
    ]);
    assert.deepEqual(texts(tell(late, "Not approved again.", 2)), [
      "Feed on.",
      "Not approved again.",
      "Signal saved.",
    ]);
    assert.deepEqual(texts(tell(late, null, 2)), ["Feed on.", "Signal saved."]);
    assert.equal(tell(waiting, null, 3), waiting);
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
