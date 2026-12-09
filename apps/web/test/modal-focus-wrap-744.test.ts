import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// DESIGN.md Dialogs (web), Focus: "While open, `Tab` and `Shift+Tab` stay
// inside the dialog and the page behind is inert." A native modal <dialog>
// lets one keystroke past either end fall to the page body (verifier 744a),
// so the shared Modal wraps focus itself. Round 3 (verifier, 53c71d46): the
// wrap must follow the browser's own tab order, not a list of selectors, or
// stops the list misses (a <summary>, an <iframe>) are skipped.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

type Fake = {
  name: string;
  /** What the browser does with Tab: whether this is a stop in its order. */
  tabbable: boolean;
  /** Whether el.focus() takes (false when hidden, disabled or inert). */
  focusable: boolean;
  attrs: Record<string, string>;
  tabIndex: number;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  focus(): void;
};

type Spec = string | { name: string; tabbable?: boolean; focusable?: boolean };

/**
 * A dialog in a fake browser. Its children, in document order, are the start
 * guard, the given elements and the end guard, as keepFocusInside lays them
 * out. press() moves focus the way the browser does (to the next element it
 * treats as a stop) and, when focus lands on a guard, runs wrapAt as the
 * guard's focus listener does.
 */
function fakeDialog(specs: Spec[]) {
  const doc: { activeElement: unknown } = { activeElement: null };
  const make = (s: Spec, attrs: Record<string, string> = {}): Fake => {
    const o = typeof s === "string" ? { name: s } : s;
    const el: Fake = {
      name: o.name,
      tabbable: o.tabbable ?? true,
      focusable: o.focusable ?? true,
      attrs,
      tabIndex: 0,
      hasAttribute: (n) => n in el.attrs,
      getAttribute: (n) => el.attrs[n] ?? null,
      focus() {
        if (el.focusable) doc.activeElement = el;
      },
    };
    return el;
  };
  const start = make("START-GUARD", { "data-focus-edge": "" });
  const end = make("END-GUARD", { "data-focus-edge": "" });
  const stops = specs.map((s) => make(s));
  const all = [start, ...stops, end];
  const dialog = { ownerDocument: doc, querySelectorAll: () => all };
  const press = (
    wrapAt: typeof import("../src/modal-dialog.ts").wrapAt,
    shift: boolean,
  ) => {
    const at = all.indexOf(doc.activeElement as Fake);
    let i = at;
    do i += shift ? -1 : 1;
    while (
      i >= 0 &&
      i < all.length &&
      !(all[i]?.tabbable && all[i]?.focusable)
    );
    const next = all[i];
    if (!next) {
      doc.activeElement = { name: "BODY" };
      return;
    }
    doc.activeElement = next;
    if (next === start || next === end)
      wrapAt(dialog, next === start ? "start" : "end", true);
  };
  const focused = () => (doc.activeElement as { name: string } | null)?.name;
  return { stops, press, focused, dialog };
}

async function walk(specs: Spec[], start: string) {
  const { wrapAt } = await import("../src/modal-dialog.ts");
  const d = fakeDialog(specs);
  d.stops.find((s) => s.name === start)?.focus();
  const seen: (string | undefined)[] = [];
  for (const shift of [false, false, false, false, true, true, true, true]) {
    d.press(wrapAt, shift);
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
    const { wrapAt } = await import("../src/modal-dialog.ts");
    const d = fakeDialog([
      { name: "Close", tabbable: false, focusable: false },
      "Keep mail service",
      "Turn off",
    ]);
    d.stops[2]?.focus();
    d.press(wrapAt, false);
    assert.equal(d.focused(), "Keep mail service");
    d.press(wrapAt, true);
    assert.equal(d.focused(), "Turn off");
  });

  it("every Modal installs the wrap, and both dialogs above are Modals", () => {
    assert.match(
      read("modal-dialog.ts"),
      /export function useModalDialog[\s\S]*?return keepFocusInside\(dialog\);/,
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

describe("the wrap follows the browser's own tab order (#744 round 3)", () => {
  it("Planner › Schedule changes: Tab from Close reaches Changes during baseline 1", async () => {
    // The sheet: ×, then the previous baseline's <details>, closed, whose
    // <summary> is a stop and whose content takes no focus.
    const seen = await walk(
      [
        "Close",
        "Changes during baseline 1",
        { name: "Row inside the closed disclosure", focusable: false },
      ],
      "Close",
    );
    assert.equal(seen[0], "Changes during baseline 1");
    assert.equal(seen[1], "Close");
    assert.ok(!seen.includes("BODY"));
    // ScheduleChangesSheet is a WeekSheet, which opens through useModalDialog.
    assert.match(read("planner/ScheduleChangesSheet.tsx"), /<WeekSheet/);
    assert.match(read("planner/WeekSheet.tsx"), /useModalDialog\(ref\)/);
  });

  it("keeps no list of focusable selectors and never takes Tab from the browser", () => {
    const src = read("modal-dialog.ts");
    assert.doesNotMatch(src, /a\[href\]|\bbutton, input\b/);
    assert.doesNotMatch(src, /addEventListener\("keydown"/);
    assert.doesNotMatch(src, /preventDefault/);
  });

  it("wraps only at the guards, to the element at the other end that takes focus", async () => {
    const { focusEdge } = await import("../src/modal-dialog.ts");
    const d = fakeDialog([
      { name: "Hidden first", focusable: false },
      "Frame",
      "Middle",
      "Summary",
      { name: "Negative tabindex", tabbable: false },
    ]);
    const negative = d.stops[4];
    assert.ok(negative);
    negative.attrs.tabindex = "-1";
    assert.equal(focusEdge(d.dialog, "first"), true);
    assert.equal(d.focused(), "Frame");
    assert.equal(focusEdge(d.dialog, "last"), true);
    assert.equal(d.focused(), "Summary");
  });

  it("coming back from the browser's own controls, Tab enters at the first stop and Shift+Tab at the last", async () => {
    const { wrapAt } = await import("../src/modal-dialog.ts");
    const d = fakeDialog(["Close", "Middle", "Last"]);
    wrapAt(d.dialog, "start", false);
    assert.equal(d.focused(), "Close");
    wrapAt(d.dialog, "end", false);
    assert.equal(d.focused(), "Last");
  });
});
