import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, describe, it } from "node:test";

// #660: Android asks to discard with the Material 3 dialog `Alert` draws.
// This drives the real `ask-discard.ts` with `react-native` swapped for a
// recording `Alert`, then presses its buttons and dismisses it the way
// Android's system Back or a tap outside does.

type Button = { text: string; style?: string; onPress?: () => void };
type Options = { cancelable?: boolean; onDismiss?: () => void };
type Call = [string, string, Button[], Options | undefined];

const calls: Call[] = [];
(globalThis as { __alerts?: Call[] }).__alerts = calls;

const fake = `export const Alert = { alert: (...a) => globalThis.__alerts.push(a) };`;
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      if (specifier === "react-native")
        return { shortCircuit: true, url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(fake)}`)} };
      return next(specifier, context);
    }`)}`,
);
const { showDiscardSheet } = await import("../src/sites/ask-discard.ts");
const { discard } = await import("../src/sites/copy.ts");

function ask() {
  let discarded = 0;
  calls.length = 0;
  showDiscardSheet("Your changes to this site are not saved.", () => {
    discarded += 1;
  });
  assert.equal(calls.length, 1, "one Alert");
  const [title, , buttons, options] = calls[0] as Call;
  return { title, buttons, options, discarded: () => discarded };
}

describe("Android discard prompt (#660)", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it("asks with the discard title, Keep editing and a destructive Discard", () => {
    const { title, buttons } = ask();
    assert.equal(title, discard.title);
    assert.deepEqual(
      buttons.map((b) => [b.text, b.style]),
      [
        [discard.keep, "cancel"],
        [discard.discard, "destructive"],
      ],
    );
  });

  it("discards only from Discard", () => {
    const prompt = ask();
    prompt.buttons[0]?.onPress?.();
    assert.equal(prompt.discarded(), 0, "Keep editing keeps the edits");
    prompt.buttons[1]?.onPress?.();
    assert.equal(prompt.discarded(), 1);
  });

  it("lets system Back or a tap outside dismiss it as Keep editing", () => {
    const prompt = ask();
    assert.equal(prompt.options?.cancelable, true, "the dialog is cancelable");
    assert.equal(typeof prompt.options?.onDismiss, "function");
    prompt.options?.onDismiss?.();
    assert.equal(prompt.discarded(), 0, "dismissing keeps the edits");
  });
});
