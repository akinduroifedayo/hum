import assert from "node:assert/strict";
import { register } from "node:module";
import { it, mock } from "node:test";

// #1701: `Save reason` closes a sheet with the keyboard up, and Android lays
// the page behind it out again once that hides. This drives the real
// `after-keyboard.ts` over a keyboard and frames the test moves by hand.

const phone = {
  up: false,
  asked: 0,
  events: new Map<string, () => void>(),
  frames: [] as (() => void)[],
};
Object.assign(globalThis, {
  __phone: phone,
  requestAnimationFrame: (run: () => void) => phone.frames.push(run),
});
const fake = `const p = globalThis.__phone;
export const Keyboard = {
  isVisible: () => p.up,
  dismiss: () => { p.asked++; },
  addListener: (name, run) => {
    p.events.set(name, run);
    return { remove: () => p.events.delete(name) };
  },
};`;
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      if (specifier === "react-native")
        return { shortCircuit: true, url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(fake)}`)} };
      return next(specifier, context);
    }`)}`,
);
const { afterKeyboard } = await import("../src/shell/after-keyboard.ts");
const draw = () => {
  for (const run of phone.frames.splice(0)) run();
};
const start = (ios: boolean, up: boolean) => {
  phone.up = up;
  const went: boolean[] = [];
  afterKeyboard(ios, (wasUp) => went.push(wasUp));
  return went;
};

it("goes back on the next frame with no keyboard up", () => {
  const went = start(false, false);
  assert.deepEqual(went, []);
  draw();
  assert.deepEqual(went, [false]);
  assert.equal(phone.asked, 0);
});

it("waits for the keyboard to go and the page to be laid out again, once", () => {
  for (const [ios, event] of [
    [false, "keyboardDidHide"],
    [true, "keyboardWillHide"],
  ] as const) {
    const went = start(ios, true);
    draw();
    assert.deepEqual(went, [], "not while the keyboard is still there");
    const hide = phone.events.get(event);
    assert.ok(hide);
    hide();
    assert.deepEqual(went, [], "not before the page has its room back");
    hide();
    draw();
    assert.deepEqual(went, [true]);
    assert.equal(phone.events.size, 0);
  }
});

it("still goes back when a leaving keyboard says nothing", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const went = start(false, true);
    mock.timers.tick(5000);
    draw();
    assert.deepEqual(went, [true]);
    assert.equal(phone.events.size, 0);
  } finally {
    mock.timers.reset();
  }
});
