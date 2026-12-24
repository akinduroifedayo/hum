import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { contrastRatio, contrastThreshold, resolvedColors } from "@hum/tokens";
import {
  type CssRule,
  cssRules,
  inKeyframes,
  spelledOut,
  subject,
  withoutNot,
} from "./css-rules.ts";

// #1361: how People, a person, adding one, Agents and Sites look. Words are
// words, a role has no box, nothing is near black, and what can be typed in or
// pressed reads against what is under it.
const src = new URL("../src/", import.meta.url);
const rules: CssRule[] = globSync("**/*.css", { cwd: src })
  .filter((file) => !file.startsWith("ui-proof/"))
  .sort()
  .flatMap((file) => cssRules(readFileSync(new URL(file, src), "utf8")))
  .filter((rule) => !inKeyframes(rule));

/** Every rule, wherever it stands, that paints an element with this class
    while nothing is being sent. */
const paints = (name: string) =>
  rules.filter((rule) =>
    rule.selectors
      .flatMap(spelledOut)
      .filter((selector) => !selector.includes(".is-busy"))
      .some((selector) =>
        new RegExp(`\\.${name}(?![\\w-])`).test(subject(withoutNot(selector))),
      ),
  );
/** What those rules say about a box around it: a line, a fill, a corner. */
const box = (name: string) => {
  const found = paints(name);
  assert.ok(found.length > 0, `nothing styles .${name}`);
  return found
    .flatMap(({ declarations }) => declarations)
    .filter(
      ([property, value]) =>
        /^(border|background|outline|box-shadow)/.test(property) &&
        !/^(0|none|transparent)$/.test(value),
    );
};
/** What the rule with exactly this selector says, outside any query. */
const says = (selector: string, property: string) =>
  rules
    .filter(
      (rule) => rule.within.length === 0 && rule.selectors.includes(selector),
    )
    .flatMap(({ declarations }) => declarations)
    .filter(([name]) => name === property)
    .at(-1)?.[1];
const reads = (
  ink: string,
  paper: string,
  wanted: keyof typeof contrastThreshold,
) => {
  for (const scheme of ["light", "dark"] as const) {
    const colour = resolvedColors(scheme) as Record<string, string>;
    const [on = "", under = ""] = [ink, paper].map((name) => colour[name]);
    const ratio = contrastRatio(on, under, colour["bg-sheet"]);
    assert.ok(
      ratio >= contrastThreshold[wanted],
      `${ink} on ${paper}, ${scheme}: ${ratio.toFixed(2)}`,
    );
  }
};

describe("People, Agents and Sites in the new look (#1361)", () => {
  it("writes roles, codes and the current site as plain words", () => {
    for (const name of [
      "role-words",
      "role-site",
      "sites-tag",
      "panel-code",
      "add-role",
    ])
      assert.deepEqual(box(name), [], name);
    const count = rules.filter((rule) =>
      rule.selectors.some((s) => /\.can-do summary(?: > )? ?span$/.test(s)),
    );
    assert.ok(count.length > 0);
    for (const { declarations } of count)
      for (const [property] of declarations)
        assert.doesNotMatch(property, /^(border|background|padding)/);
  });

  it("draws no dashed box around a role", () => {
    const dashed = rules
      .filter(({ declarations }) =>
        declarations.some(([, value]) => /\bdashed\b/.test(value)),
      )
      .flatMap(({ selectors }) => selectors)
      .filter((selector) =>
        /\.[\w-]*(role|inherited|site-tile)/.test(selector),
      );
    assert.deepEqual(dashed, []);
  });

  it("fills and outlines nothing on these pages near black", () => {
    for (const name of [
      "person-avatar",
      "agent-key-once",
      "agent-keybox",
      "link-card",
      "lock-card",
      "taken-card",
      "site-role-row",
      "form-panel",
    ])
      for (const [property, value] of box(name))
        assert.doesNotMatch(
          value,
          /--(text-primary|obsidian|tab-current-bg|people-fill)/,
          `.${name} ${property}`,
        );
    const tiles = rules
      .filter(({ selectors }) =>
        selectors.some((s) => s.includes(".site-tile.is-strong")),
      )
      .flatMap(({ selectors }) => selectors);
    assert.deepEqual(tiles, []);
  });

  it("keeps the outline of the link field and its words readable", () => {
    assert.match(
      says(".link-field", "border") ?? "",
      /var\(--border-control\)/,
    );
    // The link's own ground: the sheet in light, the tray in dark.
    for (const paper of ["bg-sheet", "bg-tray"]) {
      reads("border-control", paper, "AA-UI");
      reads("text-secondary", paper, "AA");
      reads("text-muted", paper, "AA");
    }
  });

  it("gives a row the settings height and a list row its own", () => {
    assert.equal(says(".person-row", "min-height"), "42px");
    assert.equal(says(".site-role-row", "min-height"), "48px");
    assert.equal(says(".site-limit", "min-height"), "48px");
  });

  it("puts a limit's field right of its words, and beneath them when narrow", () => {
    assert.match(says(".site-limit", "grid-template") ?? "", /"name control"/);
    const narrow = rules.find(
      (rule) =>
        rule.selectors.includes(".site-limit") &&
        rule.within.some((query) => query.includes("site-limits")),
    );
    assert.match(
      narrow?.declarations.find(([name]) => name === "grid-template")?.[1] ??
        "",
      /"name" auto "help" auto "control"/,
    );
  });

  it("keeps the white tick in a box that is ticked", () => {
    assert.equal(
      says(
        '.hum-choices label > span[aria-hidden="true"] .shell-icon',
        "color",
      ),
      "inherit",
    );
  });

  it("quiets the roles that were not picked while it is sent", () => {
    const cell =
      ":is(.add-fields, .role-editor).is-busy .add-role:not(:has(input:checked))";
    assert.equal(says(cell, "background"), "var(--bg-elevated)");
    assert.equal(
      says(`${cell} .hum-choice-name`, "color"),
      "var(--text-secondary)",
    );
    reads("text-secondary", "bg-elevated", "AA");
  });

  it("scrolls the hidden words with the page, never the whole app", () => {
    assert.equal(says(".people-body", "position"), "relative");
  });

  it("lines things up: Change last, no second line, panels under the title", () => {
    assert.equal(says(".site-role-change", "grid-column-end"), "-1");
    assert.equal(says(".can-do > details", "border-block-start"), undefined);
    assert.equal(says(".site-profile", "margin-inline"), undefined);
  });

  it("writes why Save is off in quiet words that read", () => {
    for (const reason of [
      ".role-editor-reason",
      ".site-limit-reason",
      ".sites-new-reason",
    ]) {
      assert.equal(says(reason, "color"), "var(--text-secondary)");
      assert.match(says(reason, "font") ?? "", /^400 12\.5px \/ 18px/);
    }
    reads("text-secondary", "bg-sheet", "AA");
  });
});
