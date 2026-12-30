import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type Drawn, elements } from "./drive-component.ts";

// The minimized Ask Hum bar floats over the corner where a person approves or
// rejects. The buttons, keyboard focus and a toast all stay clear of it (#1492).
// A browser proves the boxes; this holds what they are made from.

const { ApprovalFoot } = await import("../src/conflicts/ApprovalItemView.tsx");
const { liftToast } = await import("../src/shell/lift-toast.ts");

const css = readFileSync(
  new URL("../src/approvals.css", import.meta.url),
  "utf8",
)
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ");
const floats = ":has(.ask-frame:not(.is-docked) > .ask-pill)";
/** What a selector sets in one part of the sheet. */
const rule = (part: string, selector: string) =>
  part.split(`${selector} {`)[1]?.split("}")[0] ?? "";
const after = (media: string) => css.split(`@media ${media} {`)[1] ?? "";
const beside = css.split("@media (max-width: 599px) {")[0] ?? "";
const above = after("(max-width: 599px)");
const short = after("(max-width: 599px) and (max-height: 479px)");
const low = after("(max-width: 767px) and (max-height: 379px)");

describe("an approval's buttons beside a minimized Ask Hum", () => {
  it("stop short of it, and count only what reaches past the side column", () => {
    const foot = rule(beside, `.shell${floats} .apv-foot`);
    assert.match(foot, /--apv-ask-column: 0px;/);
    assert.match(
      foot,
      /--apv-ask-room: calc\( var\(--ask-pill-width, 0px\) \+ 2 \* var\(--space-md\) - var\(--apv-ask-column\) \);/,
    );
    assert.match(
      foot,
      /padding-inline-end: max\(var\(--space-2xl\), var\(--apv-ask-room\)\);/,
    );
    assert.match(
      rule(beside, `.shell.is-wide${floats} .apv-foot`),
      /--apv-ask-column: var\(--rail-width\);/,
    );
  });

  it("stand above it where a row is too narrow for both", () => {
    const foot = rule(above, `.shell${floats} .apv-foot`);
    assert.match(foot, /--apv-ask-rise: calc\(var\(--ask-pill-height, 0px\)/);
    assert.match(foot, /padding-block-end: var\(--apv-ask-rise\);/);
    // A long reason scrolls inside the foot, so its button comes clear as well.
    assert.match(foot, /scroll-padding-block-end: var\(--apv-ask-rise\);/);
  });

  it("scroll with the page where it is too short, and keep focus clear", () => {
    assert.match(
      rule(short, ":is(.inbox-pushed-head, .apv-foot)"),
      /position: static;/,
    );
    assert.match(
      rule(short, `.shell${floats} .apv-sheet`),
      /scroll-padding-block-end: calc\( var\(--ask-pill-height, 0px\)/,
    );
  });

  // A pinned head and foot would leave a toast no page to lie over.
  it("scroll on a page that short, and Ask Hum's own row with them", () => {
    assert.match(
      rule(low, ".apv-sheet > :is(.inbox-pushed-head, .apv-foot)"),
      /position: static;/,
    );
    assert.match(
      rule(css, ".apv-ask-dock > .ask-frame.is-docked"),
      /position: static;/,
    );
  });

  it("change nothing while Ask Hum is open, closed or docked", () => {
    for (const [, selector = ""] of css.matchAll(/([^{}]*)\{[^{}]*ask-pill-/g))
      assert.ok(selector.includes(floats), selector);
  });
});

describe("a toast over an approval", () => {
  const drawn = (over: object) =>
    elements(
      ApprovalFoot({
        item: {},
        foot: {
          kind: "decide",
          text: "Nobody can start this yet.",
          own: false,
        },
        changes: [],
        unsent: "",
        timeZone: "UTC",
        online: true,
        ...over,
      } as never),
    ).find((e: Drawn) => e.props.className === "apv-foot");

  it("is told how tall every kind of foot is", () => {
    for (const over of [
      {},
      { unknown: true },
      { foot: { kind: "over", title: "Approved", lines: [], reason: "" } },
    ])
      assert.equal(drawn(over)?.props.ref, liftToast);
  });

  // A strip of its own at the top moved Previous and Next from under a pointer.
  it("lies over a narrow page where toast-room.ts says, and moves nothing", () => {
    // Over Ask Hum and the Reject dialog too.
    const region = ".shell.is-narrow:has(.apv-foot) .shell-toast-region";
    assert.match(rule(css, region), /bottom: var\(--toast-low, 0px\);/);
    assert.match(rule(css, region), /max-height: var\(--toast-most, none\);/);
    assert.doesNotMatch(css, /apv-sheet[^{}]*\{[^{}]*border-block-start/);
    // Too many words scroll inside it, and Dismiss stays in view.
    assert.match(rule(css, `${region} > .shell-toast`), /overflow-y: auto;/);
    assert.match(
      rule(css, ".shell.is-narrow:has(.apv-foot) .shell-toast-dismiss"),
      /position: sticky;/,
    );
  });

  it("gives the end of a narrow page room to come out from under it", () => {
    const sheet = ".shell.is-narrow .apv-sheet:has(> .apv-foot)";
    assert.match(
      rule(css, sheet),
      /padding-block-end: var\(--toast-end, 0px\)/,
    );
    assert.match(
      rule(css, `${sheet} > .inbox-work`),
      /padding-block-end: calc\( ?var\(--space-lg\) \+ var\(--toast-work, 0px\)/,
    );
  });

  it("gives the end of an open Ask Hum's answer that room too", () => {
    assert.match(
      rule(css, ".shell.is-narrow:has(.apv-foot) .ask-body::after"),
      /height: var\(--toast-work, 0px\);/,
    );
    // And focus on its last buttons stops there.
    assert.match(
      rule(css, ".shell.is-narrow:has(.apv-foot) .ask-body"),
      /scroll-padding-block-end: calc\( ?var\(--space-sm\) \+ var\(--toast-work, 0px\)/,
    );
  });

  it("lets a short Ask Hum scroll its question out from under it", () => {
    // With or without a toast: a scroll that ended with it left the head behind.
    const asked = ".shell.is-narrow:has(.apv-foot)";
    assert.match(rule(css, `${asked} .ask-panel`), /overflow-y: auto;/);
    // A bar that came with the toast would move the question sideways.
    assert.match(rule(css, `${asked} .ask-panel`), /scrollbar-width: none;/);
    // The answer passes on what it can't scroll itself.
    assert.match(rule(css, `${asked} .ask-body`), /overscroll-behavior: auto;/);
    // Outside the layout, so nothing moves to make the room.
    const room = rule(css, `${asked} .ask-form::after`);
    assert.match(room, /position: absolute;/);
    assert.match(room, /height: var\(--toast-end, 0px\);/);
  });

  it("stands above the foot, off its buttons", () => {
    assert.match(
      css,
      /:has\(\.apv-foot\) \.shell-toast-region \{ bottom: calc\([^;]*var\(--toast-action-bar-height, 0px\)/,
    );
  });
});
