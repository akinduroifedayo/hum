import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { trackPresses } from "../src/guest/presses.ts";

/** A button as the press tracking sees it. */
function aButton() {
  const attributes = new Map<string, string>();
  const button = {
    hold: (held: boolean) => attributes.set("aria-disabled", String(held)),
    getAttribute: (name: string) => attributes.get(name) ?? null,
    closest: () => button,
  };
  return button;
}
type Button = ReturnType<typeof aButton>;

function page() {
  let result: unknown = null;
  const presses = trackPresses(() => result);
  const send = <T extends object>(
    handler: (event: never) => void,
    button: Button,
    more?: T,
  ) => {
    let stopped = false;
    const stop = () => {
      stopped = true;
    };
    handler({
      target: button,
      preventDefault: stop,
      stopPropagation: stop,
      ...more,
    } as never);
    return !stopped;
  };
  return {
    shows: (next: unknown) => {
      result = next;
    },
    down: (b: Button) => send(presses.onPointerDownCapture, b),
    cancel: () => presses.onPointerCancelCapture(),
    /** Whether the click reached the button. */
    click: (b: Button, detail = 1) =>
      send(presses.onClickCapture, b, { detail }),
    keyDown: (b: Button, key: string, repeat = false) =>
      send(presses.onKeyDownCapture, b, { key, repeat }),
    keyUp: (b: Button, key: string) => send(presses.onKeyUpCapture, b, { key }),
  };
}

describe("a press in the guest's close-out", () => {
  it("acts when the whole press is made on one button", () => {
    const at = page();
    const complete = aButton();
    at.down(complete);
    assert.equal(at.click(complete), true);
    assert.equal(at.keyDown(complete, "Enter"), true);
    assert.equal(at.click(complete, 0), true);
    assert.equal(at.keyDown(complete, " "), true);
    assert.equal(at.keyUp(complete, " "), true);
  });

  it("drops a press that began while the button was held", () => {
    const at = page();
    const complete = aButton();
    complete.hold(true);
    at.down(complete);
    assert.equal(at.keyDown(complete, "Enter"), false);
    assert.equal(at.keyDown(complete, " "), false);
    complete.hold(false);
    assert.equal(at.keyUp(complete, " "), false);
    assert.equal(at.click(complete), false);
    // The next whole press works the first time.
    at.down(complete);
    assert.equal(at.click(complete), true);
    assert.equal(at.keyDown(complete, " "), true);
    assert.equal(at.keyUp(complete, " "), true);
  });

  it("drops a press that began before the result it lands after", () => {
    const at = page();
    const cancel = aButton();
    at.down(cancel);
    at.keyDown(cancel, " ");
    at.shows({});
    assert.equal(at.keyUp(cancel, " "), false);
    assert.equal(at.click(cancel), false);
  });

  it("drops a click whose press began on Check again", () => {
    const at = page();
    at.down(aButton());
    assert.equal(at.click(aButton()), false);
  });

  it("never acts on a held key's repeats", () => {
    const at = page();
    const check = aButton();
    const complete = aButton();
    assert.equal(at.keyDown(check, "Enter"), true);
    assert.equal(at.keyDown(check, "Enter", true), false);
    assert.equal(at.keyDown(complete, "Enter", true), false);
    at.keyDown(check, " ");
    assert.equal(at.keyDown(complete, " ", true), false);
    assert.equal(at.keyUp(complete, " "), false);
  });

  it("lets assistive technology click, even after a press that came to nothing", () => {
    const at = page();
    const complete = aButton();
    assert.equal(at.click(complete, 0), true);
    assert.equal(at.click(complete), true);
    at.down(complete);
    at.cancel();
    assert.equal(at.click(complete), true);
    complete.hold(true);
    assert.equal(at.click(complete, 0), false);
    at.down(complete);
    complete.hold(false);
    assert.equal(at.click(complete, 0), true);
  });
});
