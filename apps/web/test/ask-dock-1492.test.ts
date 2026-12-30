import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { askDock, dockNow, onDock, SHORT_PAGE } from "../src/ask/ask-dock.ts";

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
