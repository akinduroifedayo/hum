import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type Drawn, elements } from "./drive-component.ts";

// The minimized Ask Hum bar floats over the corner where a person approves or
// rejects. The buttons, keyboard focus and a toast all stay clear of it (#1492).
// A browser proves the boxes; this holds what they are made from.

const { ApprovalFoot } = await import("../src/conflicts/ApprovalItemView.tsx");
const { liftToast } = await import("../src/shell/lift-toast.ts");
const { SHORT_PAGE } = await import("../src/ask/ask-dock.ts");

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
const shortest = after(SHORT_PAGE);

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

  // Under 320px tall, a toast, Ask Hum and one button need more than the page has.
  it("scroll with Ask Hum's own row on the shortest pages, with or without it", () => {
    assert.match(
      rule(shortest, ".apv-sheet > :is(.inbox-pushed-head, .apv-foot)"),
      /position: static;/,
    );
    assert.match(
      rule(shortest, ".shell.is-narrow:has(.apv-foot) > .shell-toast-region"),
      /--apv-toast-under: 0px;/,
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

  // Laid over a narrow page, a toast hid whatever it stood on: the buttons, then
  // Ask Hum and the focus on it. Its words can be any length.
  it("has a strip of its own on a narrow page, which the sheet gives up", () => {
    const region = ".shell.is-narrow:has(.apv-foot) > .shell-toast-region";
    const strip = rule(beside, region);
    assert.match(strip, /top: calc\(var\(--sheet-head-height\)/);
    assert.match(strip, /bottom: auto;/);
    assert.match(
      rule(
        beside,
        ".shell.is-narrow:has(> .shell-toast-region > .shell-toast) .apv-sheet:has(> .apv-foot)",
      ),
      /border-block-start: calc\(var\(--toast-room, 0px\)/,
    );
    // Too many words scroll inside it, and Dismiss stays in view.
    assert.match(strip, /max-height: max\( 44px, 100dvh - /);
    assert.match(strip, /- var\(--apv-toast-under\) - 52px/);
    const any = region.replace("> .shell-toast-region", ".shell-toast-region");
    assert.match(rule(beside, `${any} > .shell-toast`), /overflow-y: auto;/);
    assert.match(
      rule(beside, ".shell.is-narrow:has(.apv-foot) .shell-toast-dismiss"),
      /position: sticky;/,
    );
    // Ask Hum keeps its room under the strip.
    assert.match(
      rule(
        short,
        `.shell.is-narrow:has(.apv-foot)${floats} > .shell-toast-region`,
      ),
      /--apv-toast-under: calc\(var\(--ask-pill-height, 0px\)/,
    );
  });

  it("never leaves the window over the Reject dialog, however long", () => {
    const over = rule(
      beside,
      ".shell.is-narrow:has(.apv-foot) dialog .shell-toast-region",
    );
    assert.match(
      over,
      /max-height: max\( ?44px, 100dvh - var\(--apv-toast-rise/,
    );
    assert.match(over, /bottom: min\( ?var\(--apv-toast-rise\), 100dvh - 44px/);
  });

  it("stands above the foot, off its buttons", () => {
    assert.match(
      css,
      /:has\(\.apv-foot\) \.shell-toast-region \{ bottom: calc\([^;]*var\(--toast-action-bar-height, 0px\)/,
    );
  });
});
