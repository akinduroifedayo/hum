import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  contrastRatio,
  contrastThreshold,
  type NextColorName,
  nextResolvedColors,
} from "@hum/tokens";
import ts from "typescript";
import {
  type CssRule,
  compareWeight,
  cssRules,
  inKeyframes,
  spelledOut,
  subject,
  weight,
  withoutNot,
} from "./css-rules.ts";

const SWITCH = '[data-look="next"] ';
const src = new URL("../src/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, src), "utf8");
const filesOf = (kind: string) =>
  globSync(`**/*.${kind}`, { cwd: src })
    .filter((file) => !file.startsWith("ui-proof/"))
    .sort();

type Rule = CssRule & { file: string };
const rules: Rule[] = filesOf("css").flatMap((file) =>
  cssRules(read(file))
    .filter((rule) => !inKeyframes(rule))
    .map((rule) => ({ ...rule, file })),
);
const look = rules.filter((rule) => rule.file === "look.css");

const says = (rule: CssRule, property: string, value: string | RegExp) =>
  rule.declarations.some(
    ([name, is]) =>
      name === property &&
      (typeof value === "string" ? value === is : value.test(is)),
  );

/** Whether the switch gives this selector's element that value, by weight and
 * not by which stylesheet loads last. */
function switched(
  selector: string,
  property: string,
  value: string | RegExp,
  within = "",
): boolean {
  const wanted = SWITCH + withoutNot(selector);
  return look.some(
    (rule) =>
      (rule.within.length === 0 || rule.within.join() === within) &&
      says(rule, property, value) &&
      rule.selectors.some(
        (each) =>
          compareWeight(weight(each), weight(selector)) > 0 &&
          spelledOut(each).some((one) => withoutNot(one) === wanted),
      ),
  );
}

interface Tag {
  file: string;
  name: string;
  classes: string[];
  type: string | null;
}

/** Every element written in the pages, with each class its `className` can have. */
const tags: Tag[] = filesOf("tsx").flatMap((file) => {
  const found: Tag[] = [];
  const page = ts.createSourceFile(
    file,
    read(file),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const words = (node: ts.Node): string[] => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
      return node.text.split(/\s+/).filter(Boolean);
    const inside: string[] = [];
    ts.forEachChild(node, (child) => {
      inside.push(...words(child));
    });
    return inside;
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attribute = (name: string) =>
        node.attributes.properties.find(
          (each): each is ts.JsxAttribute =>
            ts.isJsxAttribute(each) && each.name.getText() === name,
        )?.initializer;
      const className = attribute("className");
      const type = attribute("type");
      found.push({
        file,
        name: node.tagName.getText(),
        classes: className ? words(className) : [],
        type: type && ts.isStringLiteral(type) ? type.text : null,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(page);
  return found;
});

const typedIn = ["input", "select", "textarea"];
const notTyped = ["checkbox", "radio", "range", "file", "hidden"];

describe("the new look's field outlines", () => {
  const schemes = ["light", "dark"] as const;
  const grounds: NextColorName[] = ["bg-ground", "bg-sheet", "bg-elevated"];
  const lowest = (name: NextColorName) =>
    Math.min(
      ...schemes.flatMap((scheme) => {
        const colour = nextResolvedColors(scheme);
        return grounds.map((ground) =>
          contrastRatio(colour[name], colour[ground]),
        );
      }),
    );
  const colours = Object.keys(nextResolvedColors("light")) as NextColorName[];
  const faint = new Set<string>(
    colours.filter((name) => lowest(name) < contrastThreshold["AA-UI"]),
  );

  const named = (selector: string) =>
    subject(withoutNot(selector)).match(/\.[\w-]+/g) ?? [];
  const each = rules.flatMap((rule) =>
    rule.selectors
      .flatMap(spelledOut)
      .map((selector) => ({ selector, rule, names: named(selector) })),
  );
  /** Classes of a field, of a box that shows the focus of the field in it, and
   * of a card that is a choice. */
  const fields = new Set([
    ...tags
      .filter(
        ({ name, type }) =>
          name === "RadioChoice" ||
          (typedIn.includes(name) && !notTyped.includes(type ?? "")),
      )
      .flatMap(({ classes }) => classes.map((name) => `.${name}`)),
    ...each
      .filter(({ selector }) =>
        /:focus-within|:has\([^)]*(:focus|input|select)/.test(
          subject(selector),
        ),
      )
      .flatMap(({ names }) => names),
    ".lst-stepper",
  ]);
  const faintOutlines = [
    ...new Set(
      each
        .filter(
          ({ selector, rule, names }) =>
            (typedIn.includes(subject(selector).match(/^[a-z]+/)?.[0] ?? "") ||
              names.some((name) => fields.has(name))) &&
            rule.declarations.some(
              ([property, value]) =>
                /^border(-color)?$/.test(property) &&
                faint.has(value.match(/var\(--([\w-]+)\)$/)?.[1] ?? ""),
            ),
        )
        .map(({ selector }) => selector),
    ),
  ];

  /** Outlines that are not what shows where to type or pick. */
  const left: Record<string, string> = {
    ".auth-input.is-locked": "read only",
    ".hum-input[readonly]": "read only",
    ".guest-row": "a row that opens a page",
    ".notif-push-card": "its radio dot has the outline",
    ".pm-mode": "its radio dot has the outline",
    ".pm-mode.is-chosen": "its radio dot has the outline",
    ".purchase-offer": "its radio dot has the outline",
    ".wo-compose .wo-urgency-row": "its radio dot has the outline",
    '[data-look="next"] .wo-hold-reason-option':
      "its radio dot has the outline",
    ".wo-card.is-selected": "a selected row",
    ".wo-evidence-preview": "the frame of a photo",
  };

  it("read at 3:1 in both themes, or are listed with a reason", () => {
    assert.ok(faint.has("border-strong") && faint.has("border-hairline"));
    assert.ok(!faint.has("border-control") && !faint.has("text-primary"));
    assert.ok(faintOutlines.length > Object.keys(left).length);
    assert.deepEqual(
      faintOutlines
        .filter(
          (selector) =>
            !["var(--border-control)", "var(--text-primary)"].some((outline) =>
              switched(selector, "border-color", outline),
            ),
        )
        .sort(),
      Object.keys(left).sort(),
    );
  });

  it("cover the filter that is a list inside a button's box", () => {
    assert.ok(
      switched(".flg-chip-select", "border-color", "var(--border-control)"),
    );
  });

  it("read at 3:1 around a field Hum filled in", () => {
    const share = look
      .filter((rule) =>
        rule.selectors.includes('[data-look="next"] .hum-input.is-ai'),
      )
      .flatMap((rule) => rule.declarations)
      .map(
        ([, value]) =>
          value.match(
            /^color-mix\(in srgb, var\(--signal-focus\) (\d+)%, transparent\)$/,
          )?.[1],
      )
      .find(Boolean);
    assert.ok(share, "the switch sets the outline");
    for (const scheme of schemes) {
      const colour = nextResolvedColors(scheme);
      const channel = (hex: string, at: number) =>
        Number.parseInt(hex.slice(at, at + 2), 16);
      const mixed = [1, 3, 5].map((at) => {
        const line = channel(colour["signal-focus"], at) * Number(share);
        const fill =
          channel(colour["signal-focus-bg"], at) * (100 - Number(share));
        return Math.round((line + fill) / 100)
          .toString(16)
          .padStart(2, "0");
      });
      for (const ground of [...grounds, "signal-focus-bg"] as const)
        assert.ok(
          contrastRatio(`#${mixed.join("")}`, colour[ground]) >=
            contrastThreshold["AA-UI"],
          `${scheme}, on ${ground}`,
        );
    }
  });
});

describe("the new look's menus opened from the keyboard", () => {
  const instant = look.findIndex(
    (rule) =>
      says(rule, "animation", "none") &&
      rule.selectors.some((selector) => selector.includes("[data-instant]")),
  );

  it("are instant, under reduced motion too", () => {
    const rule = look[instant];
    assert.ok(rule);
    assert.deepEqual(rule.within, []);
    const parts = rule.selectors.flatMap(spelledOut).map((selector) => ({
      name: subject(selector).replace("[data-instant]", ""),
      weighs: weight(selector),
    }));
    assert.deepEqual(parts.map(({ name }) => name).sort(), [
      ".quick-panel",
      ".site-switcher",
      ".tsp-menu",
    ]);
    const slower = rules.flatMap((other) =>
      other.selectors
        .flatMap(spelledOut)
        .filter((selector) => {
          const part = parts.find(({ name }) =>
            new RegExp(`\\${name}(?![\\w-])`).test(subject(selector)),
          );
          if (!part || !says(other, "animation", /^(?!none$)/)) return false;
          const more = compareWeight(weight(selector), part.weighs);
          return (
            more > 0 ||
            (more === 0 &&
              (other.file !== "look.css" || look.indexOf(other) > instant))
          );
        })
        .map((selector) => [selector, ...other.within].join(" in ")),
    );
    assert.deepEqual(slower, []);
  });
});

describe("the new look's links under a finger", () => {
  const coarse = "@media (pointer: coarse)";
  /** Links with room already, and where it comes from. */
  const large: Record<string, string> = {
    ".req-link": "44px high in requests.css",
    ".wo-photo-tile": "an 88px photo",
    ".asset-picture-open": "fills its picture, 44px or more",
    "comments/Thread.tsx": "a 56px photo",
  };
  /** Links with no class, by the box they are in. */
  const inside: Record<string, string> = {
    "asset-types/DefaultPmDialog.tsx": ".at-summary a",
    "asset-types/TypeDialogs.tsx": ".at-summary a",
    "locations/AssetForm.tsx": ".asset-form-problem a",
  };

  it("are 44px, or are listed with where the room comes from", () => {
    const links = tags.filter(
      ({ name, classes }) => name === "a" && !classes.includes("hum-btn"),
    );
    assert.ok(links.length > 10);
    const small = links
      .map(({ file, classes }) =>
        classes[0] ? `a.${classes[0]}` : (inside[file] ?? file),
      )
      .filter(
        (link) =>
          !(link.replace(/^a(?=\.)/, "") in large) &&
          !switched(link, "min-height", "44px", coarse) &&
          !switched(
            `${link}::after`,
            "inset",
            "min(0px, calc(50% - 22px))",
            coarse,
          ),
      );
    assert.deepEqual(small, []);
  });

  it("include the picture in a row of assets", () => {
    for (const side of ["min-width", "min-height"])
      assert.ok(
        switched(".asset-row-open .asset-picture", side, "44px", coarse),
      );
  });
});

describe("the new look's motion", () => {
  const sizes =
    /(^|[\s,])(all|(min-|max-)?(width|height|(inline|block)-size)|(margin|padding)[\w-]*|gap|flex[\w-]*|grid[\w-]*|border-width|font-size|line-height)(?=[\s,]|$)/;

  it("never animates a size", () => {
    const moving = rules
      .filter(
        (rule) =>
          says(rule, "transition", sizes) ||
          says(rule, "transition-property", sizes),
      )
      .flatMap((rule) =>
        rule.selectors.flatMap(spelledOut).map((selector) => ({
          selector,
          within: rule.within.join(),
        })),
      );
    assert.ok(moving.length > 0);
    assert.deepEqual(
      moving
        .filter(
          ({ selector, within }) =>
            !switched(
              selector,
              "transition",
              /^(none|transform [^,]*)$/,
              within,
            ) &&
            !switched(
              selector,
              "transition",
              /^(none|transform [^,]*)$/,
              "@media (prefers-reduced-motion: no-preference)",
            ),
        )
        .map(({ selector }) => selector),
      [],
    );
  });

  it("has no keyframes that change a size", () => {
    const frames = filesOf("css").flatMap((file) =>
      cssRules(read(file))
        .filter(inKeyframes)
        .filter((rule) => rule.declarations.some(([name]) => sizes.test(name)))
        .map((rule) => `${file} ${rule.within.join(" ")}`),
    );
    assert.deepEqual(frames, []);
  });
});
