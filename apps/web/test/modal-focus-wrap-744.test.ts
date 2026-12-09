import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// DESIGN.md Dialogs (web), Focus: "While open, `Tab` and `Shift+Tab` stay
// inside the dialog and the page behind is inert." A native modal <dialog>
// lets one keystroke past either end fall to the page body (verifier 744a),
// so the shared Modal wraps focus itself.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

type Fake = {
  name: string;
  tabIndex: number;
  disabled: boolean;
  focus(): void;
  getClientRects(): { length: number };
};

/** A dialog with the given tab stops, in order; tracks focus and keystrokes. */
function fakeDialog(names: string[]) {
  const doc: { activeElement: unknown } = { activeElement: null };
  const body = { name: "BODY" };
  const stops: Fake[] = names.map((name) => ({
    name,
    tabIndex: 0,
    disabled: false,
    focus() {
      doc.activeElement = this;
    },
    getClientRects: () => ({ length: 1 }),
  }));
  const dialog = {
    ownerDocument: doc,
    contains: (node: unknown) => stops.includes(node as Fake),
    querySelectorAll: () => stops,
    closest: () => dialog,
  };
  for (const s of stops)
    Object.assign(s, {
      closest: (sel: string) => (sel === "dialog" ? dialog : null),
    });
  /** Presses Tab; without a wrap the browser moves to the next stop or the body. */
  const press = (
    wrap: typeof import("../src/modal-dialog.ts").wrapTab,
    shift: boolean,
  ) => {
    let prevented = false;
    wrap(dialog, {
      key: "Tab",
      shiftKey: shift,
      defaultPrevented: false,
      target: doc.activeElement,
      preventDefault: () => {
        prevented = true;
      },
    });
    if (prevented) return;
    const at = stops.indexOf(doc.activeElement as Fake);
    const next = shift ? at - 1 : at + 1;
    doc.activeElement = stops[next] ?? body;
  };
  const focused = () => (doc.activeElement as { name: string } | null)?.name;
  return { stops, press, focused, body };
}

async function walk(names: string[], start: string) {
  const { wrapTab } = await import("../src/modal-dialog.ts");
  const d = fakeDialog(names);
  d.stops.find((s) => s.name === start)?.focus();
  const seen: (string | undefined)[] = [];
  for (const shift of [false, false, false, false, true, true, true, true]) {
    d.press(wrapTab, shift);
    seen.push(d.focused());
  }
  return seen;
}

describe("the shared Modal keeps Tab and Shift+Tab inside (#744, DESIGN.md Dialogs (web) Focus)", () => {
  it("Turn off…: from Keep mail service, no keystroke lands on the page body", async () => {
    // Tab order in the Turn off dialog: ×, Keep mail service, Turn off and delete settings.
    const seen = await walk(
      ["Close", "Keep mail service", "Turn off and delete settings"],
      "Keep mail service",
    );
    assert.deepEqual(seen, [
      "Turn off and delete settings",
      "Close",
      "Keep mail service",
      "Turn off and delete settings",
      "Keep mail service",
      "Close",
      "Turn off and delete settings",
      "Keep mail service",
    ]);
    assert.ok(!seen.includes("BODY"));
  });

  it("the leave prompt (Discard your changes?) wraps the same way", async () => {
    const seen = await walk(["Close", "Keep editing", "Discard"], "Close");
    assert.deepEqual(seen, [
      "Keep editing",
      "Discard",
      "Close",
      "Keep editing",
      "Close",
      "Discard",
      "Keep editing",
      "Close",
    ]);
    assert.ok(!seen.includes("BODY"));
  });

  it("skips disabled controls, such as × while busy", async () => {
    const { wrapTab } = await import("../src/modal-dialog.ts");
    const d = fakeDialog(["Close", "Keep mail service", "Turn off"]);
    const [close, , turnOff] = d.stops;
    assert.ok(close && turnOff);
    close.disabled = true;
    turnOff.focus();
    d.press(wrapTab, false);
    assert.equal(d.focused(), "Keep mail service");
    d.press(wrapTab, true);
    assert.equal(d.focused(), "Turn off");
  });

  it("every Modal installs the wrap, and both dialogs above are Modals", () => {
    assert.match(
      read("modal-dialog.ts"),
      /addEventListener\("keydown",[\s\S]*?wrapTab\(dialog, event\)|wrapTab\(dialog, event\)[\s\S]*?addEventListener\("keydown"/,
    );
    assert.match(
      read("asset-types/TypeDialogs.tsx"),
      /export function Modal[\s\S]*?useModalDialog\(ref\)/,
    );
    assert.match(
      read("mail-service/MailServicePage.tsx"),
      /function TurnOffDialog[\s\S]*?<Modal/,
    );
    assert.match(
      read("priority/PrioritySettingsPage.tsx"),
      /function LeaveDialog[\s\S]*?<Modal/,
    );
  });
});
