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
const [beside = "", above = "", short = ""] = css.split(
  /@media \(max-width: 599px\)(?: and \(max-height: 479px\))? \{/,
);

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

  it("stands above the foot, off its buttons", () => {
    assert.match(
      css,
      /:has\(\.apv-foot\) \.shell-toast-region \{ bottom: calc\([^;]*var\(--toast-action-bar-height, 0px\)/,
    );
  });
});
