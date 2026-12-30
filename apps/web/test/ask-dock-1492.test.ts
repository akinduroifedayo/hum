import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  askDock,
  carryFocus,
  dockNow,
  onDock,
  SHORT_PAGE,
} from "../src/ask/ask-dock.ts";

// On the shortest approval pages the minimized Ask Hum bar scrolls with the
// page, in a row under the buttons (#1492).

const page = (short: boolean) => {
  const media = Object.assign(new EventTarget(), { matches: short });
  let asked = "";
  Object.assign(globalThis, {
    matchMedia: (query: string) => {
      asked = query;
      return media;
    },
  });
  return {
    asked: () => asked,
    turn(to: boolean) {
      media.matches = to;
      media.dispatchEvent(new Event("change"));
    },
  };
};
const row = () => ({}) as HTMLElement;
afterEach(() => Reflect.deleteProperty(globalThis, "matchMedia"));

describe("Ask Hum's row on a short approval", () => {
  it("takes the bar only while the page is that short", () => {
    const { asked, turn } = page(false);
    const node = row();
    const heard: (HTMLElement | null)[] = [];
    const deaf = onDock(() => heard.push(dockNow()));
    const leave = askDock(node);
    assert.equal(asked(), SHORT_PAGE);
    assert.equal(dockNow(), null);
    turn(true);
    assert.equal(dockNow(), node);
    turn(false);
    turn(true);
    leave?.();
    assert.equal(dockNow(), null, "the bar floats again when the page goes");
    assert.deepEqual(heard, [node, null, node, null]);
    turn(false);
    turn(true);
    assert.equal(dockNow(), null, "a page that left takes nothing");
    deaf();
  });

  it("goes to the next approval's row, whichever comes or goes first", () => {
    page(true);
    const next = row();
    const leave = askDock(row());
    const leaveNext = askDock(next);
    leave?.();
    assert.equal(dockNow(), next);
    leaveNext?.();
  });
});

describe("focus on Ask Hum's bar as it moves", () => {
  const body = {};
  const button = (keys: boolean) => {
    const made = {
      calls: [] as unknown[],
      matches: () => keys,
      focus(how: unknown) {
        made.calls.push(how);
        at(made);
      },
    };
    return made;
  };
  const at = (activeElement: unknown) =>
    Object.assign(globalThis, { document: { body, activeElement } });
  const bar = (keys = true) => {
    let drawn = [button(keys), button(keys)];
    const focus = carryFocus(() => drawn as never);
    return {
      focus,
      drawn: () => drawn,
      /** React takes the bar out of one place and draws it in the other. */
      move() {
        if (drawn.includes((document as never as Doc).activeElement)) at(body);
        drawn = [button(keys), button(keys)];
      },
    };
  };
  type Doc = { activeElement: ReturnType<typeof button> };
  afterEach(() => Reflect.deleteProperty(globalThis, "document"));

  it("goes to the same button there, both ways", () => {
    for (const which of [0, 1]) {
      const { focus, drawn, move } = bar();
      at(drawn()[which]);
      for (const _ of ["into the row", "back out"]) {
        focus.leave();
        move();
        focus.arrive();
        assert.equal(document.activeElement, drawn()[which]);
        assert.deepEqual(drawn()[which]?.calls, [{ preventScroll: false }]);
      }
    }
  });

  it("leaves the page where it is after a pointer", () => {
    const { focus, drawn, move } = bar(false);
    at(drawn()[0]);
    focus.leave();
    move();
    focus.arrive();
    assert.deepEqual(drawn()[0]?.calls, [{ preventScroll: true }]);
  });

  it("lasts while one approval's row leaves and the next one's comes", () => {
    const { focus, drawn, move } = bar();
    at(drawn()[0]);
    focus.leave();
    move();
    focus.leave();
    focus.arrive();
    assert.equal(document.activeElement, drawn()[0]);
  });

  it("takes focus from nothing else, then or later", () => {
    const { focus, drawn, move } = bar();
    const link = button(true);
    at(link);
    focus.leave();
    move();
    focus.arrive();
    assert.equal(document.activeElement, link);
    at(drawn()[0]);
    focus.leave();
    move();
    at(link);
    focus.arrive();
    at(body);
    focus.arrive();
    assert.equal(document.activeElement, body);
  });
});
