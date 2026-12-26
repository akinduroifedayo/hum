import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type ColorTokenName,
  contrastRatio,
  contrastThreshold,
  resolvedColors,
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

const src = new URL("../src/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, src), "utf8");
const filesOf = (kind: string) =>
  globSync(`**/*.${kind}`, { cwd: src })
    .filter((file) => !file.startsWith("ui-proof/"))
    .sort();

/** The stylesheets in the order they load: the app's own, then each page's. */
const app = [...read("main.tsx").matchAll(/^import "\.\/(.+\.css)";$/gm)].map(
  ([, file = ""]) => file,
);
const sheets = [
  ...app,
  ...filesOf("css").filter((file) => !app.includes(file)),
];
const rules: CssRule[] = sheets.flatMap((file) =>
  cssRules(read(file)).filter((rule) => !inKeyframes(rule)),
);

const says = (rule: CssRule, property: string, value: string | RegExp) =>
  rule.declarations.some(
    ([name, is]) =>
      name === property &&
      (typeof value === "string" ? value === is : value.test(is)),
  );

/** Every rule's selectors one by one, in the order they load. */
const written = rules.flatMap((rule) =>
  rule.selectors.flatMap(spelledOut).map((selector) => ({ selector, rule })),
);

/** The parts of a selector, each as the names, states and tag in it. */
const partsOf = (selector: string) =>
  withoutNot(selector)
    .replace(/\s*[>+~]\s*/g, " ")
    .split(" ")
    .filter((part) => part && part !== ":root")
    .map(
      (part) =>
        part.match(/::?[\w-]+(\(.*\))?|\.[\w-]+|\[.*?\]|^[a-z]+/g) ?? [],
    );

/** Whether everything `selector` picks is also picked by `other`. */
function covers(other: string, selector: string): boolean {
  const mine = partsOf(selector);
  const theirs = partsOf(other);
  const has = (whole: string[] = [], part: string[] = []) =>
    part.every((name) => whole.includes(name));
  if (!has(mine.pop(), theirs.pop())) return false;
  let at = 0;
  for (const part of mine)
    if (at < theirs.length && has(part, theirs[at])) at++;
  return at === theirs.length;
}

/** What the page shows for a property of what `selector` picks: the heaviest rule
 * wins, and of two that weigh the same the one that loads last. */
function shown(
  selector: string,
  property: string,
  within = "",
): string | undefined {
  const shorthands: Record<string, string> = {
    "border-color": "border",
    "background-image": "background",
    "padding-inline": "padding",
  };
  const names = [shorthands[property] ?? property, property];
  let winner: { value: string; weighs: ReturnType<typeof weight> } | undefined;
  for (const { selector: other, rule } of written) {
    if (rule.within.length > 0 && rule.within.join() !== within) continue;
    const value = rule.declarations
      .filter(([name]) => names.includes(name))
      .at(-1)?.[1];
    if (value === undefined || !covers(other, selector)) continue;
    const weighs = weight(other);
    if (!winner || compareWeight(weighs, winner.weighs) >= 0)
      winner = { value, weighs };
  }
  return winner?.value;
}

interface Tag {
  file: string;
  name: string;
  classes: string[];
  type: string | null;
  /** Whether the page can turn it off. */
  locks: boolean;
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
        locks: node.attributes.properties.some(
          (each) =>
            ts.isJsxAttribute(each) && each.name.getText() === "disabled",
        ),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(page);
  return found;
});

const typedIn = ["input", "select", "textarea"];
const notTyped = ["checkbox", "radio", "range", "file", "hidden"];

describe("field outlines", () => {
  const schemes = ["light", "dark"] as const;
  const grounds: ColorTokenName[] = [
    "bg-ground",
    "bg-sheet",
    "bg-elevated",
    "signal-focus-bg",
  ];
  const lowest = (name: ColorTokenName) =>
    Math.min(
      ...schemes.flatMap((scheme) => {
        const colour = resolvedColors(scheme);
        return grounds.map((ground) =>
          contrastRatio(colour[name], colour[ground]),
        );
      }),
    );
  const colours = Object.keys(resolvedColors("light")) as ColorTokenName[];
  const token = (value = "") => value.match(/var\(--([\w-]+)\)$/)?.[1] ?? "";
  const faint = new Set<string>(
    colours.filter((name) => lowest(name) < contrastThreshold["AA-UI"]),
  );

  const named = (selector: string) =>
    subject(withoutNot(selector)).match(/\.[\w-]+/g) ?? [];
  const each = written.map(({ selector, rule }) => ({
    selector,
    rule,
    names: named(selector),
  }));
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
  const outlined = [
    ...new Set(
      each
        .filter(
          ({ selector, rule, names }) =>
            (typedIn.includes(subject(selector).match(/^[a-z]+/)?.[0] ?? "") ||
              names.some((name) => fields.has(name))) &&
            rule.declarations.some(([property]) =>
              /^border(-color)?$/.test(property),
            ),
        )
        .map(({ selector }) => selector),
    ),
  ];

  /** Outlines that are not what shows where to type or pick. */
  const left: Record<string, string> = {
    ".purchase-offer": "its radio dot has the outline",
    ".wo-compose .wo-urgency-row": "its radio dot has the outline",
    ".wo-hold-reason-option": "its radio dot has the outline",
    ".wo-card.is-selected": "a selected row",
    ".wo-evidence-preview": "the frame of a photo",
  };

  it("read at 3:1 in both themes, or are listed with a reason", () => {
    assert.ok(faint.has("border-strong") && faint.has("border-hairline"));
    assert.ok(!faint.has("border-control") && !faint.has("text-primary"));
    assert.ok(outlined.length > 40, `${outlined.length} outlines`);
    const reasoned = Object.keys(left);
    const low = outlined.filter((selector) =>
      faint.has(token(shown(selector, "border-color"))),
    );
    assert.deepEqual(
      low.filter((selector) => !reasoned.some((one) => covers(one, selector))),
      [],
    );
    assert.deepEqual(
      reasoned.filter((one) => !low.includes(one)),
      [],
    );
  });

  it("read at 3:1 in a row that is selected, picked, open, in use or under the mouse", () => {
    const state =
      /\.is-(selected|current|chosen|picked|active|open|on)\b|\[aria-(selected|current|pressed|expanded)|\[data-selected|:checked|:hover|:active|:focus/;
    /** Fills of a button, a link, a chip or an avatar, which hold no typed field.
     * A rating's label holds its own radio, which reads at 3:1 on the sheet. */
    const noField = [
      "btn-primary-bg",
      "link-fg",
      "text-primary",
      "tab-current-fg",
      "signal-clear",
      "border-hairline",
      "nav-press-bg",
      "var(--at-scale-selected-bg, var(--hum-graphite-900))",
      "var(--hum-redline-text)",
      "color-mix(in srgb, var(--bg-sheet) 16%, transparent)",
      "color-mix(in srgb, var(--bg-sheet) 24%, transparent)",
      "color-mix(in srgb, var(--signal-focus) 12%, transparent)",
      "color-mix(in srgb, var(--text-primary) 5%, transparent)",
    ];
    /** The colours a value stands for, through a page's own names. */
    const named = (value: string): string[] => {
      const name = value.match(/^var\(--([\w-]+)\)$/)?.[1] ?? "";
      if (colours.some((colour) => colour === name)) return [name];
      const set = rules
        .flatMap((rule) => rule.declarations)
        .filter(([property]) => name && property === `--${name}`);
      return set.length > 0 ? set.flatMap(([, own]) => named(own)) : [value];
    };
    const fills = new Set(
      written
        .filter(({ selector }) => state.test(subject(withoutNot(selector))))
        .flatMap(({ rule }) => rule.declarations)
        .filter(([name]) => /^background(-color)?$/.test(name))
        .flatMap(([, value]) => named(value))
        .filter((name) => !noField.includes(name)),
    );
    assert.ok(fills.has("signal-focus-bg") && fills.has("tab-current-bg"));
    for (const scheme of schemes) {
      const colour = resolvedColors(scheme);
      const low = [...fills].filter((fill) => {
        const ground = colour[fill as ColorTokenName];
        return (
          !ground ||
          contrastRatio(colour["border-control"], ground, colour["bg-sheet"]) <
            contrastThreshold["AA-UI"]
        );
      });
      assert.deepEqual(low, [], scheme);
    }
  });

  it("stay on a field that is read only", () => {
    assert.equal(
      token(shown(".hum-input[readonly]", "border-color")),
      "border-control",
    );
  });

  it("keep their strength on a field that can't be changed", () => {
    // A browser fades its own disabled list, so ours says it doesn't.
    assert.equal(shown(".hum-input:disabled", "opacity"), "1");
    for (const field of [
      ".hum-input[readonly]",
      ".hum-input:disabled",
      ".hum-input[readonly]:disabled",
    ]) {
      assert.equal(token(shown(field, "border-color")), "border-control");
      assert.equal(
        token(shown(field, "background-color")),
        "bg-elevated",
        field,
      );
      assert.equal(token(shown(field, "color")), "text-secondary", field);
    }
    for (const file of ["ui/input.tsx", "ui/textarea.tsx", "ui/select.tsx"]) {
      assert.match(read(file), /"ui-locked"/, file);
      assert.doesNotMatch(read(file), /"ui-disabled"/, file);
    }
  });

  it("keep their strength, and so do the words, while a form is sent", () => {
    const forms = [
      ".auth-fields",
      ".add-fields",
      ".at-dialog-body",
      ".cl-section",
      ".cl-editor",
      ".cl-panel",
      ".co-section",
      ".comment-compose",
      ".part-issue-form",
      ".wo-cost-estimate-form",
      ".wo-guest-invite",
      ".role-editor",
    ];
    assert.ok(tags.some(({ classes }) => classes.includes("is-busy")));
    for (const form of forms) {
      assert.equal(shown(`${form}.is-busy`, "opacity") ?? "1", "1", form);
      for (const control of [
        ".hum-input",
        ".hum-input:disabled",
        ".hum-btn:disabled",
        "[data-disabled]",
        ".at-scale",
        ".at-drawings",
      ])
        assert.equal(
          shown(`${form}.is-busy ${control}`, "opacity") ?? "1",
          "1",
          `${form} ${control}`,
        );
      for (const locked of [".hum-input:disabled", "[data-disabled]"])
        assert.equal(
          shown(`${form}.is-busy ${locked}`, "cursor"),
          "progress",
          `${form} ${locked}`,
        );
    }
    assert.equal(shown(".auth-link.auth-back:disabled", "opacity"), "1");
    // Each form that locks its fields on the Work Orders page marks itself, or is
    // a shared dialog, which does it.
    const page = new Set(
      tags
        .filter(({ file }) =>
          /^(work-orders|comments)\/|^parts\/PartIssues/.test(file),
        )
        .filter(
          ({ name, type, locks }) =>
            locks && typedIn.includes(name) && !notTyped.includes(type ?? ""),
        )
        .map(({ file }) => file),
    );
    assert.ok(page.size >= 6, [...page].join());
    assert.deepEqual(
      [...page].filter(
        (file) =>
          !tags.some(
            (tag) =>
              tag.file === file &&
              (tag.name === "Modal" || tag.classes.includes("is-busy")),
          ),
      ),
      [],
    );
    // A form that marks itself as sending is one of these.
    assert.deepEqual(
      tags
        .filter(({ classes }) => classes.includes("is-busy"))
        .filter(
          ({ classes }) =>
            !forms.some((form) => classes.includes(form.slice(1))),
        )
        .map(({ file, classes }) => `${file} ${classes.join(" ")}`),
      [],
    );
  });

  it("stay in every state of the shared fields, which name them as classes", () => {
    const shared = filesOf("tsx").filter((file) =>
      /border-border-input\b/.test(read(file)),
    );
    for (const file of ["ui/input.tsx", "ui/textarea.tsx"])
      assert.ok(shared.includes(file), file);
    assert.deepEqual(
      shared.flatMap((file) =>
        [
          ...read(file).matchAll(
            /(?<![\w-])(?:[\w-]+:)*border-(?:hairline|strong)\b/g,
          ),
        ].map(([name]) => `${file} ${name}`),
      ),
      [],
    );
  });

  it("read at 3:1 around a field Hum filled in", () => {
    assert.equal(
      shown(".hum-input.is-ai", "border-color"),
      "var(--plate-ai-field-border)",
    );
    const shares = rules
      .flatMap((rule) => rule.declarations)
      .filter(([name]) => name === "--plate-ai-field-border")
      .map(
        ([, value]) =>
          value.match(
            /^color-mix\( ?in srgb, var\(--signal-focus\) (\d+)%, transparent ?\)$/,
          )?.[1],
      );
    // The nameplate form names it. A PM draft shows its value as text (#1355).
    assert.equal(shares.length, 1);
    for (const share of shares)
      for (const scheme of schemes) {
        const colour = resolvedColors(scheme);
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
        for (const ground of grounds)
          assert.ok(
            contrastRatio(`#${mixed.join("")}`, colour[ground]) >=
              contrastThreshold["AA-UI"],
            `${share}% ${scheme}, on ${ground}`,
          );
      }
  });
});

describe("menus opened from the keyboard", () => {
  for (const menu of [
    ".quick-panel",
    ".site-switcher",
    ".tsp-menu",
    ".wo-status-sheet",
    ".audit-rail",
  ])
    it(`${menu} is instant, under reduced motion too`, () => {
      const named = new RegExp(`\\${menu}(?![\\w-])`);
      const moving = written.filter(
        ({ selector, rule }) =>
          named.test(subject(selector)) &&
          !selector.includes("[data-instant]") &&
          says(rule, "animation", /^(?!none$)/),
      );
      assert.ok(moving.length > 0);
      // From each way it moves, in and out, at every width.
      for (const { selector, rule } of moving)
        assert.equal(
          shown(`${selector}[data-instant]`, "animation", rule.within.join()),
          "none",
          [selector, ...rule.within].join(" in "),
        );
    });

  // Opened by mouse, it can still be shut by Escape.
  for (const [leaving, file, closes] of [
    [
      ".site-switcher.is-leaving",
      "shell/SiteSwitcher.tsx",
      /useLayoutEffect\(\(\) => \{\s*if \(leaving !== null\) markMotion\(ref\.current\);\s*\}, \[leaving\]\)/,
    ],
    [
      ".tsp-menu.is-closing",
      "labour/TimeSheetExportDialog.tsx",
      /useLayoutEffect\(\(\) => \{\s*if \(menu !== "closed"\) markMotion\(menuRef\.current\);[^}]*\}, \[menu\]\)/,
    ],
  ] as const)
    it(`${leaving} asks again how it is being shut`, () => {
      assert.ok(
        written.some(
          ({ selector, rule }) =>
            subject(selector) === leaving &&
            says(rule, "animation", /^(?!none$)/),
        ),
        "it has a way out to animate",
      );
      assert.match(read(file), closes);
    });

  it("the rail's tips and shortcuts are instant too, opening and closing", () => {
    const fading = written.filter(
      ({ selector, rule }) =>
        /\.dock-(?:tip|shortcuts)(?![\w-])/.test(subject(selector)) &&
        !selector.includes("[data-instant]") &&
        says(rule, "transition", /^(?!none$)/),
    );
    assert.ok(
      fading.some(({ rule }) => rule.within.join().includes("reduce")),
      "reduced motion has a fade of its own",
    );
    for (const { rule } of fading)
      for (const state of [
        ".dock-tip",
        ".dock-tip.is-open",
        ".dock-tip.dock-shortcuts",
        ".dock-tip.dock-shortcuts.is-open",
      ])
        assert.equal(
          shown(`${state}[data-instant]`, "transition", rule.within.join()),
          "none",
          [state, ...rule.within].join(" in "),
        );
    assert.match(
      read("shell/Dock.tsx"),
      /useLayoutEffect\(\(\) => markMotion\(tipRef\.current\), \[tipOpen\]\)/,
    );
  });

  it("includes every panel that pops, a list to choose from too", () => {
    const popping = filesOf("tsx").filter((file) =>
      /<AriaPopover\b/.test(read(file)),
    );
    assert.ok(popping.includes("ui/select.tsx"));
    for (const file of popping)
      assert.match(
        read(file),
        /className=\{\(\) =>\s*cx\([^;]*popMotion\(\)/,
        file,
      );
  });
});

describe("buttons and fields under a finger", () => {
  const coarse = "@media (pointer: coarse)";
  const mouseOnly = /not (all and )?\(pointer: coarse\)|\(pointer: fine\)/;
  const classesOf = (wanted: (tag: Tag) => boolean) =>
    new Set(
      tags
        .filter(wanted)
        .flatMap(({ classes }) => classes.map((name) => `.${name}`)),
    );
  const pressed = classesOf(({ name }) => /button$|^summary$/i.test(name));
  const typed = classesOf(
    ({ name, type }) =>
      typedIn.includes(name) && !notTyped.includes(type ?? ""),
  );
  /** The sizes a page can name, each at its smallest. */
  const named = new Map<string, number>();
  const tokens = readFileSync(
    new URL("../../../packages/tokens/tokens.css", import.meta.url),
    "utf8",
  );
  for (const [name, value] of [...cssRules(tokens), ...rules].flatMap(
    (rule) => rule.declarations,
  ))
    if (/^--/.test(name) && /^[\d.]+px$/.test(value))
      named.set(
        name,
        Math.min(named.get(name) ?? Infinity, Number.parseFloat(value)),
      );
  /** A size in pixels. One this can't read counts as none, so it is reported. */
  const pixels = (value: string) =>
    /^[\d.]+(px)?$/.test(value)
      ? Number.parseFloat(value)
      : (named.get(value.match(/^var\((--[\w-]+)\)$/)?.[1] ?? "") ?? 0);
  const kinds = {
    width: { tag: /^(button|summary)\b/, classes: pressed },
    height: {
      tag: /^(button|summary|input|select)\b/,
      classes: new Set([...pressed, ...typed]),
    },
  };

  for (const side of ["width", "height"] as const)
    it(`keep a ${side} of 44px where a page sets a smaller one`, () => {
      const names = [
        `min-${side}`,
        side === "width" ? "min-inline-size" : "min-block-size",
      ];
      const least = (rule: CssRule) => {
        const value = rule.declarations
          .filter(([name]) => names.includes(name))
          .at(-1)?.[1];
        return value === undefined ? Number.NaN : pixels(value);
      };
      const large = written.flatMap(({ selector, rule }, at) =>
        rule.within.join() === coarse && least(rule) >= 44
          ? [{ selector, at }]
          : [],
      );
      const floor = large.find(({ selector }) => selector === ":root button");
      assert.ok(floor);
      const { tag, classes } = kinds[side];
      const small = written.filter(({ selector, rule }, at) => {
        const own = subject(withoutNot(selector));
        const loses = (to: { selector: string; at: number }) =>
          (compareWeight(weight(selector), weight(to.selector)) || at - to.at) <
          0;
        return (
          least(rule) < 44 &&
          !rule.within.some((each) => mouseOnly.test(each)) &&
          !/^(span|div)\b/.test(own) &&
          (tag.test(own) ||
            (own.match(/\.[\w-]+/g) ?? []).some((name) => classes.has(name))) &&
          // Every part of the floor weighs what its heaviest part does.
          !loses({ selector: ":root label:has([type])", at: floor.at }) &&
          !large.some((each) => covers(each.selector, selector) && loses(each))
        );
      });
      assert.deepEqual(
        small.map(({ selector, rule }) =>
          [selector, ...rule.within].join(" in "),
        ),
        [],
      );
    });

  it("draw every button of the two print labels dialogs at 44px", () => {
    const print = tags.filter(
      ({ file, name }) =>
        file === "labels/PrintLabels.tsx" && name === "button",
    );
    assert.ok(print.length > 10);
    for (const { classes } of print)
      for (const within of [".lst-modal", ".lst-studio"]) {
        const button = `${within} ${["button", ...classes].join(".")}`;
        assert.equal(shown(button, "min-height", coarse), "44px", button);
      }
  });
});

describe("what a held mouse shows", () => {
  const says = (selector: string, state: string) =>
    new RegExp(`:${state}\\b`).test(withoutNot(selector));
  /** A selector without its states, so a press and a hover of one thing match. */
  const thing = (selector: string) =>
    withoutNot(selector)
      .replace(/:(hover|active|enabled|focus-visible)\b/g, "")
      .replace(/^:root |\.shell /g, "")
      .trim();
  const wide = ({ within }: CssRule) =>
    !within.some((each) => each.includes("max-width"));

  it("is the press, never the hover under it", () => {
    const placed = written.map((each, at) => ({ ...each, at }));
    const presses = placed.filter(({ selector }) => says(selector, "active"));
    const hovers = placed.filter(
      ({ selector }) =>
        says(selector, "hover") &&
        !says(selector, "active") &&
        !/:not\([^)]*:active/.test(selector),
    );
    assert.ok(presses.length > 40 && hovers.length > 100);
    const hidden = presses.flatMap((press) =>
      hovers
        .filter((hover) => {
          const [mine, its] = [thing(press.selector), thing(hover.selector)];
          return (
            (mine === its || subject(mine) === its || subject(its) === mine) &&
            wide(press.rule) === wide(hover.rule) &&
            (compareWeight(weight(hover.selector), weight(press.selector)) ||
              hover.at - press.at) > 0 &&
            press.rule.declarations.some(([name, value]) =>
              hover.rule.declarations.some(
                ([other, is]) => other === name && is !== value,
              ),
            ) &&
            // Unless a heavier press answers for the same place.
            !presses.some(
              (other) =>
                thing(other.selector) === its &&
                (compareWeight(
                  weight(other.selector),
                  weight(hover.selector),
                ) || other.at - hover.at) > 0,
            )
          );
        })
        .map((hover) => `${press.selector} under ${hover.selector}`),
    );
    assert.deepEqual(hidden, []);
  });

  it("is the press on the chosen row too", () => {
    const chosen =
      /\.is-(selected|active|current|open)\b|\[aria-(current|selected|pressed|expanded|checked)[^\]]*\]/g;
    const bare = (selector: string) => thing(selector).replace(chosen, "");
    const states = (selector: string) =>
      withoutNot(selector).match(chosen) ?? [];
    const paints = (rule: CssRule) =>
      rule.declarations.some(([name]) =>
        /^background(-color|-image)?$/.test(name),
      );
    const placed = written
      .map((each, at) => ({ ...each, at }))
      .filter(({ rule }) => paints(rule));
    const presses = placed.filter(({ selector }) => says(selector, "active"));
    const marks = placed.filter(
      ({ selector }) =>
        states(selector).length > 0 &&
        !says(selector, "active") &&
        !says(selector, "hover"),
    );
    assert.ok(marks.length > 40);
    const after = (one: (typeof placed)[number], other: typeof one) =>
      (compareWeight(weight(one.selector), weight(other.selector)) ||
        one.at - other.at) > 0;
    const hidden = marks.flatMap((mark) => {
      const same = presses.filter(
        (press) =>
          /[.[]/.test(subject(bare(mark.selector))) &&
          subject(bare(press.selector)) === subject(bare(mark.selector)) &&
          // A press that leaves the chosen one out says so.
          !states(mark.selector).some((state) =>
            press.selector
              .match(/:not\([^)]*\)/g)
              ?.join()
              .includes(state),
          ),
      );
      return same.length > 0 && !same.some((press) => after(press, mark))
        ? [mark.selector]
        : [];
    });
    assert.deepEqual(hidden, []);
  });
});

describe("a held mouse on the settings pages (#1361)", () => {
  const mouse = "@media (hover: hover) and (pointer: fine)";
  const held = (place: string) =>
    shown(`${place}:enabled:hover:active`, "background-image", mouse) ?? "";

  it("shows on each row and small control, over its hover", () => {
    for (const name of [
      "settings-item",
      "person-row",
      "at-row",
      "at-order",
      "dpm-row-open",
      "ai-section-link",
      "ai-row-link",
      "loc-row-more",
      "ai-text-button",
      "at-link",
      "at-crumb",
      "ai-crumb",
      "dlog-crumb",
      "loc-crumb",
      "rv-crumb",
      "audit-link",
      "reason-name",
      "rov-stat",
      "rov-group",
      "wo-order-sort",
    ])
      assert.match(held(`.shell button.${name}`), /nav-press-bg/, name);
    for (const place of [
      ".auth-canvas button.auth-eye",
      ".shell .audit-chip-wrap > button.audit-chip",
      ".shell .wo-display .audit-chip-wrap > button.audit-chip",
    ])
      assert.match(held(place), /nav-press-bg/, place);
  });

  it("shows on a heading that folds, and on a row pressed by its name", () => {
    const says = (selector: string) =>
      written.some(
        (each) =>
          each.selector === selector &&
          each.rule.declarations.some(
            ([name, is]) =>
              name === "background-image" && is.includes("--nav-press-bg"),
          ),
      );
    for (const place of [
      ".shell .can-do > details > summary:active",
      ".shell .permission-lookup > summary:active",
      ".shell .loc-content-row:has(.loc-open:active) > td",
    ])
      assert.ok(says(place), place);
  });

  it("finds the menu of an asset type's field in view", () => {
    for (const [row, within] of [
      [".at-fields tr:focus-within", ""],
      [".at-fields tr:hover", mouse],
      [".at-fields", "@media (hover: none)"],
    ] as const)
      assert.equal(shown(`${row} .loc-row-more`, "opacity", within), "1", row);
  });

  it("shows on a chosen one too, in full ink", () => {
    for (const place of [
      '.shell button.person-row[aria-current="true"]',
      ".shell button.at-row.is-selected",
      '.shell button.rov-group[aria-pressed="true"]',
    ]) {
      assert.match(held(place), /nav-press-bg/, place);
      for (const ink of ["--text-secondary", "--text-muted"])
        assert.equal(
          shown(`${place}:enabled:active`, ink),
          "var(--text-primary)",
          `${ink} on ${place}`,
        );
    }
    // Blue over the blue of a chosen filter would show nothing.
    assert.match(
      held(".shell .audit-chip-wrap.is-active > button.audit-chip"),
      /var\(--text-primary\)/,
    );
  });
});

describe("a row of Work Orders", () => {
  it("shows a press that differs from the hover", () => {
    for (const [row, hover] of [
      [".wo-table tbody tr:has(.wo-row-open:active)", ".wo-table tbody tr"],
      [".wo-tray.is-beside .wo-card.nq-row:active", ".wo-tray .wo-card.nq-row"],
      [".wo-narrow-row:active", ".wo-narrow-row"],
      [".wo-set-heading button:active", ".wo-set-heading button"],
      [".nq-icon-button:enabled:active", ".nq-icon-button"],
      [".wo-toggle:not([data-pressed]):active", ".wo-toggle"],
      [".wo-preview-button:active", ".wo-preview-button"],
    ] as const) {
      const pressed = written.findLastIndex(({ selector }) => selector === row);
      assert.ok(
        written[pressed] &&
          says(written[pressed].rule, "background", "var(--bg-tray)"),
        row,
      );
      const last = written.findLastIndex(
        ({ selector }) => selector.startsWith(hover) && /:hover/.test(selector),
      );
      assert.ok(pressed > last, `${row} comes after its hover`);
    }
  });

  it("keeps its own button away from its tools, under the headings", () => {
    const tools = '.register .wo-table td[data-column="actions"]';
    const layer = (selector: string) => Number(shown(selector, "z-index"));
    assert.equal(shown(tools, "position"), "relative");
    assert.ok(layer(tools) > 0);
    assert.equal(shown(".wo-row-open::after", "z-index"), undefined);
    assert.ok(layer(".wo-table thead th") > layer(tools));
  });

  it("keeps a press just before the first tool off its own button", () => {
    // The cell starts at the preview arrow, so its edge reaches back a little.
    const edge = '.register .wo-table td[data-column="actions"]::before';
    assert.equal(shown(edge, "position"), "absolute");
    assert.equal(shown(edge, "inset-block"), "0");
    assert.equal(shown(edge, "inset-inline-end"), "100%");
    assert.equal(shown(edge, "width"), "8px");
  });
});

describe("the count beside the view being shown", () => {
  it("leaves below 1440px only for a finger, whose buttons need the room", () => {
    const leaves = written
      .filter(
        ({ selector, rule }) =>
          selector.endsWith(" .nq-tab-count") &&
          !selector.includes(":not([data-selected])") &&
          says(rule, "display", "none"),
      )
      .map(({ rule }) => rule.within.join());
    assert.deepEqual(leaves, [
      "@media (max-width: 1439px) and (pointer: coarse)",
    ]);
  });
});

describe("a chosen filter", () => {
  it("is filled blue, with its words in the sheet colour", () => {
    for (const chosen of [
      ".audit-chip-wrap.is-active .audit-chip",
      '.triage-chip[aria-pressed="true"]',
      ".inbox-chip.is-on",
    ]) {
      assert.equal(shown(chosen, "background"), "var(--link-fg)", chosen);
      assert.equal(shown(chosen, "color"), "var(--bg-sheet)", chosen);
    }
    for (const scheme of ["light", "dark"] as const) {
      const colour = resolvedColors(scheme);
      assert.ok(
        contrastRatio(
          colour["bg-sheet"],
          colour["link-fg"],
          colour["bg-sheet"],
        ) >= contrastThreshold.AA,
        scheme,
      );
    }
  });
});

describe("the headings of a table that stay in place", () => {
  it("keep their fill, so no row shows through them", () => {
    const cleared = written.filter(
      ({ selector, rule }) =>
        /(^|[ >])th($|[:[.])|thead.* td$/.test(selector) &&
        !rule.within.some((query) => query.includes("max-width")) &&
        (says(rule, "background", /^(none|transparent)$/) ||
          says(rule, "background-color", "transparent")),
    );
    assert.deepEqual(
      cleared.map(({ selector }) => selector),
      [],
    );
  });
});

describe("the cross on a chosen filter", () => {
  it("takes the colour of the words beside it", () => {
    // The base chip is dark with a pale cross, a register's is pale with a blue one.
    const chosen = written
      .map(({ selector }) => selector)
      .filter((one) => /\.is-active \.audit-chip$/.test(one));
    assert.ok(chosen.length > 1);
    for (const chip of chosen)
      assert.equal(
        shown(
          `${chip.replace(" .is-active", " .audit-chip-wrap.is-active")}-clear`,
          "color",
        ),
        shown(
          chip.replace(" .is-active", " .audit-chip-wrap.is-active"),
          "color",
        ),
        chip,
      );
  });
});

describe("the label box in the tree of places", () => {
  /** How far a tap reaches past the drawing: top, right, bottom, left. */
  const reach = (within = "") => {
    const inset = shown(".loc-row .lbl-choice::after", "inset", within) ?? "";
    const [top = 0, right = top, bottom = top, left = right] = inset
      .split(" ")
      .map((side) => -Number.parseFloat(side));
    return { top, right, bottom, left };
  };
  const box = 18;
  const gap = 5;

  it("is 44px under a finger and ends before the name", () => {
    assert.equal(shown(".loc-row", "gap"), `${gap}px`);
    const { top, right, bottom, left } = reach("@media (pointer: coarse)");
    assert.equal(left + box + right, 44);
    assert.equal(top + box + bottom, 44);
    // The arrow is one gap to its left. A 14px picture is between it and the name.
    assert.ok(left <= gap && right <= gap + 14 + gap);
  });

  it("is as high as the row under a mouse", () => {
    const { top, right, bottom, left } = reach();
    assert.equal(`${top + box + bottom}px`, shown(".loc-row", "height"));
    assert.ok(left <= gap && right <= gap);
  });
});

describe("a tick box in a table row that opens its record", () => {
  it("is ticked from anywhere in its cell", () => {
    const label = "td.lbl-choice-cell .lbl-choice label";
    assert.equal(shown("td.lbl-choice-cell", "position"), "relative");
    assert.equal(shown(label, "position"), "static");
    assert.equal(shown(`${label}::after`, "position"), "absolute");
    assert.equal(shown(`${label}::after`, "inset"), "0");
  });
});

describe("a tick box in a table under a finger", () => {
  it("has a column as wide as its target", () => {
    const columns = written.filter(
      ({ selector, rule }) =>
        subject(selector).includes(".lbl-choice-cell") &&
        !rule.within.some((each) =>
          /not (all and )?\(pointer: coarse\)/.test(each),
        ),
    );
    // The page's side is 16px at its narrowest.
    const side = "calc(var(--gutter) + ";
    const widths = columns
      .filter(({ selector }) => selector.startsWith(".loc-table"))
      .flatMap(({ rule }) => rule.declarations)
      .filter(([name]) => name === "width")
      .map(([, value]) =>
        value.startsWith(side)
          ? 16 + Number.parseFloat(value.slice(side.length))
          : Number.parseFloat(value),
      );
    assert.ok(widths.length > 0);
    assert.ok(Math.min(...widths) >= 44, widths.join());
  });

  it("keeps the box on the page's side, with its target inside the column", () => {
    const target = 44;
    const box = 18;
    const pulled = Number.parseFloat(
      shown(
        ".loc-table .lbl-choice-cell:first-child .lbl-choice",
        "margin-inline-start",
        "@media (pointer: coarse)",
      ) ?? "0",
    );
    assert.equal(pulled + (target - box) / 2, 0);
    assert.equal(
      shown(
        ".loc-table :is(th, td).lbl-choice-cell:first-child",
        "width",
        "@media (pointer: coarse)",
      ),
      `calc(var(--gutter) + ${pulled + target}px)`,
    );
  });
});

describe("what the full check found (#1363)", () => {
  it("keeps a purchase's box in the middle of its target", () => {
    for (const way of ["align-items", "justify-content"])
      assert.equal(shown(".purchase-pick > label", way), "center", way);
  });

  it("writes every hint in a token, not the browser's own grey", () => {
    for (const hint of ["input::placeholder", "textarea::placeholder"])
      assert.equal(shown(hint, "color"), "var(--text-muted)", hint);
  });

  it("keeps a loading bar inside what holds it", () => {
    assert.equal(shown(".hum-skeleton", "max-width"), "100%");
    for (const grid of [".at-skeleton .at-nameplate-text", ".dpm-skeleton-row"])
      assert.equal(
        shown(grid, "grid-template-columns"),
        "minmax(0, 1fr)",
        grid,
      );
  });

  it("leaves room for the ring at the ends of Work orders' strip", () => {
    const room = "var(--ring-room)";
    assert.equal(shown(".register-tabs", "padding-inline"), room);
    assert.equal(
      shown(".register-tabs button:focus-visible::after", "inset"),
      `0 calc(-1 * ${room})`,
    );
  });
});

describe("links under a finger", () => {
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
    "requests/RequestRecord.tsx": ".rq-photos a",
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
          shown(link, "min-height", coarse) !== "44px" &&
          shown(`${link}::after`, "inset", coarse) !==
            "min(0px, calc(50% - 22px))",
      );
    assert.deepEqual(small, []);
  });

  it("lie over the words they reach past, so the whole of it takes the tap", () => {
    const reaching = written.filter(
      ({ rule }) =>
        rule.within.join() === coarse && says(rule, "margin-block", /^-/),
    );
    assert.ok(reaching.length > 1);
    for (const { selector } of reaching)
      assert.equal(shown(selector, "position", coarse), "relative", selector);
  });

  it("stop short of each other in the details of a work order", () => {
    // Edit is centred in the heading; Status history is in the first row under it.
    const px = (value = "") => Number.parseFloat(value);
    const under =
      (px(shown(".nq-details > .nq-details-head", "min-height")) - 44) / 2;
    const padding = px(shown(".nq-facts > div", "padding"));
    const past = px(
      shown(".nq-fact-status > .nq-link", "margin-block", coarse),
    );
    assert.ok(under + padding + past >= 0, `${under} ${padding} ${past}`);
  });

  it("keep a short name level with the edge of the details", () => {
    assert.equal(
      shown(".nq-details-head > .nq-link", "text-align", coarse),
      "end",
    );
  });

  it("include the picture in a row of assets", () => {
    for (const side of ["min-width", "min-height"])
      assert.equal(
        shown(".asset-row-open .asset-picture", side, coarse),
        "44px",
      );
  });
});

describe("the menu on a comment under a finger", () => {
  it("doesn't reach over the link below it", () => {
    const menu = ".nq-activity .hum-btn.comment-actions-trigger";
    const coarse = "@media (pointer: coarse)";
    assert.equal(shown(menu, "margin-block", coarse), undefined);
    assert.equal(
      shown(".hum-btn.comment-actions-trigger", "height", coarse),
      "44px",
    );
  });
});

describe("a crowded row under a finger", () => {
  // The 44px floor takes the place of a button's own least width, so a button
  // that shrinks goes narrower than its name.
  it("scrolls or wraps, and no name spills out of its button", () => {
    assert.equal(shown('.asset-panes-list [role="tab"]', "flex-shrink"), "0");
    const phone = "@media (width < 768px)";
    assert.equal(
      shown(".pm-setup-actions .hum-btn", "flex", phone),
      "1 0 auto",
    );
    assert.equal(shown(".pm-setup-actions", "flex-wrap", phone), "wrap");
  });

  it("wraps the two buttons at the foot of a work order on a phone", () => {
    assert.equal(shown(".wo-bar-row", "flex-wrap"), "wrap");
    for (const button of [".hum-btn", ".wo-status-anchor"])
      assert.equal(
        shown(`.wo-bar-row > ${button}`, "min-width"),
        "max-content",
        button,
      );
  });

  it("keeps a button whole beside words that wrap", () => {
    for (const button of [
      ".register .register-tabs button",
      ".wo-note > .hum-btn",
      ".wo-dialog-error > .hum-btn",
      ".nq-list-note > .hum-btn",
      ".nq-tool-count > .nq-link",
      ".nq-details-head > .nq-link",
      ".wo-override > .audit-link",
    ])
      assert.equal(shown(button, "flex"), "none", button);
  });
});

describe("motion", () => {
  const sizes =
    /(^|[\s,])(all|(min-|max-)?(width|height|(inline|block)-size)|(margin|padding)[\w-]*|gap|flex[\w-]*|grid[\w-]*|border-width|font-size|line-height)(?=[\s,]|$)/;

  it("never animates a size", () => {
    assert.ok(rules.some((rule) => says(rule, "transition", /./)));
    assert.deepEqual(
      written
        .filter(
          ({ rule }) =>
            says(rule, "transition", sizes) ||
            says(rule, "transition-property", sizes),
        )
        .map(({ selector }) => selector),
      [],
    );
  });

  // As the mouse lets go, the words would take their resting colour at once
  // over a ground still on its way back from the pressed one.
  it("never fades a row whose words change colour while it is held", () => {
    const held = new Set(
      written
        .filter(
          ({ selector, rule }) =>
            /:active(?![\w-])/.test(subject(selector)) &&
            rule.declarations.some(([name]) =>
              /^--(text-|.+-text$)/.test(name),
            ),
        )
        .flatMap(({ selector }) => subject(selector).match(/^\.[\w-]+/) ?? []),
    );
    for (const row of [".parts-result-btn", ".inbox-row", ".pw-day-head"])
      assert.ok(held.has(row), row);
    // A row can go by a second name, with a fade of its own.
    const names = new Set(
      tags
        .filter(({ classes }) => classes.some((name) => held.has(`.${name}`)))
        .flatMap(({ classes }) => classes.map((name) => `.${name}`)),
    );
    assert.ok(names.has(".purchase-row"));
    const fades = /(^|[\s,])(all|color|background(-color|-image)?)(?=[\s,]|$)/;
    assert.deepEqual(
      written
        .filter(
          ({ selector, rule }) =>
            (subject(selector).match(/\.[\w-]+/g) ?? []).some((name) =>
              names.has(name),
            ) &&
            (says(rule, "transition", fades) ||
              says(rule, "transition-property", fades)),
        )
        .map(({ selector }) => selector),
      [],
    );
  });

  it("keeps the words of a chosen day readable while its heading is held", () => {
    const named = (value = "") => value.match(/^var\(--([\w-]+)\)$/)?.[1] ?? "";
    const press = named(shown(".pw-day-head:active", "background"));
    const chosen = named(shown(".pw-grid thead [data-selected]", "background"));
    for (const scheme of ["light", "dark"] as const) {
      const colour = resolvedColors(scheme);
      const [red, green, blue, share] = (
        colour[press as ColorTokenName].match(/[\d.]+/g) ?? []
      ).map(Number);
      const under = colour[chosen as ColorTokenName];
      const ground = [red, green, blue]
        .map((channel = 0, at) => {
          const below = Number.parseInt(
            under.slice(1 + at * 2, 3 + at * 2),
            16,
          );
          return Math.round(channel * (share ?? 1) + below * (1 - (share ?? 1)))
            .toString(16)
            .padStart(2, "0");
        })
        .join("");
      for (const word of [
        ".pw-day-title",
        '.pw-grid [aria-current="date"] .pw-day-title strong',
        ".pw-day-title > .shell-icon",
        ".pw-day-ratio",
      ]) {
        const ink = named(shown(word, "color"));
        const held = named(shown(".pw-day-head:active", `--${ink}`)) || ink;
        assert.ok(
          contrastRatio(colour[held as ColorTokenName], `#${ground}`) >=
            contrastThreshold.AA,
          `${word} in --${held} on #${ground}, ${scheme}`,
        );
      }
    }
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

describe("fields on a narrow page", () => {
  it("hold text of 16px, so a phone's browser doesn't zoom in", () => {
    const wideOnly = /min-width: (7[6-9]\d|[89]\d\d|\d{4,})/;
    const typed = tags.filter(
      ({ name, type }) =>
        typedIn.includes(name) && !notTyped.includes(type ?? ""),
    );
    const classes = new Set(
      typed.flatMap((tag) => tag.classes.map((name) => `.${name}`)),
    );
    const placed = written.map((each, at) => ({ ...each, at }));
    const floor = placed.find(
      ({ selector, rule }) =>
        selector === ":root textarea" &&
        rule.within.join() === "@media (max-width: 767px)" &&
        says(rule, "font-size", "16px"),
    );
    assert.ok(floor);
    // Every part of the floor weighs what its heaviest part does.
    const least = weight(":root input:not([type])");
    const small = placed.filter(({ selector, rule, at }) => {
      const own = subject(withoutNot(selector));
      const size = rule.declarations
        .filter(([name]) => name === "font" || name === "font-size")
        .at(-1)?.[1];
      return (
        size !== undefined &&
        !/\b(1[6-9]|[2-9]\d)px/.test(size) &&
        !rule.within.some((each) => wideOnly.test(each)) &&
        !/::/.test(own) &&
        (typedIn.includes(own.match(/^[a-z]+/)?.[0] ?? "") ||
          (own.match(/\.[\w-]+/g) ?? []).some((name) => classes.has(name))) &&
        (compareWeight(weight(selector), least) || at - floor.at) > 0
      );
    });
    assert.deepEqual(
      small.map(({ selector }) => selector),
      [],
    );
  });
});

/** Every class the parts of a page can carry. */
const classesOf = (...files: string[]) =>
  new Set(
    tags
      .filter(({ file }) => files.includes(file))
      .flatMap(({ classes }) => classes),
  );
/** Rules for something on a page, by nothing but names that page has. */
const reachingOnly = (page: Set<string>) =>
  written.filter(({ selector }) => {
    const whole = withoutNot(selector).replace(/:where\(([^()]*)\)/g, "$1");
    const names = (whole.match(/\.[\w-]+/g) ?? []).map((name) => name.slice(1));
    return names.length > 0 && names.every((name) => page.has(name));
  });

// An asset's page has a job's columns, and its sections fail the same way.
describe("a dialog a job's record holds", () => {
  it("keeps the margins that centre it (#1360)", () => {
    assert.equal(
      shown(
        ".wo-record-left > .part-issues > dialog.part-dialog",
        "margin-block",
      ),
      undefined,
    );
  });
});

describe("the panels of a job's record", () => {
  const onAsset = classesOf("locations/AssetPage.tsx", "shell/States.tsx");
  const reaching = reachingOnly(onAsset);

  it("stay off the asset's page, which has none", () => {
    assert.ok(onAsset.has("wo-record-left") && !onAsset.has("wo-job"));
    assert.deepEqual(
      reaching
        .filter(({ rule }) =>
          rule.declarations.some(([, value]) => value.includes("var(--nq-")),
        )
        .map(({ selector }) => selector),
      [],
    );
  });

  it("leave its sections in panels of their own, with room between them", () => {
    assert.ok(
      !reaching.some(({ selector }) => /section \+ section/.test(selector)),
    );
    for (const side of ["left", "right"]) {
      const column = `.asset-page .wo-record-${side}`;
      assert.equal(
        shown(`${column} > .asset-section`, "border"),
        "1px solid var(--border-hairline)",
      );
      assert.equal(shown(column, "gap"), "16px");
    }
  });

  it("leave a section that didn't load there as on any other page", () => {
    assert.ok(onAsset.has("state-failed"));
    assert.deepEqual(
      reaching
        .filter(
          ({ selector }) =>
            /\.wo-record\b.*\.state-(failed|section)/.test(selector) &&
            // The asset's page draws its own (#1354).
            !selector.startsWith(".asset-page "),
        )
        .map(({ selector }) => selector),
      [],
    );
  });
});

// A PM's setup lists its steps in a job's rows, under headings of its own.
describe("the sections of a job's checklist", () => {
  const onPm = classesOf("pms/PmContents.tsx");
  const drawn = (part: RegExp) =>
    reachingOnly(onPm).filter(
      ({ selector, rule }) =>
        part.test(selector) &&
        rule.declarations.some(([name]) => /^border(-top)?$/.test(name)),
    );

  it("keep their line between them off a PM's setup", () => {
    assert.ok(onPm.has("cl-group") && !onPm.has("cl-section"));
    assert.deepEqual(drawn(/\.cl-group$/), []);
  });

  it("leave a PM's line under the name of each section", () => {
    const [line, ...others] = drawn(/\.cl-step(:first-child)?$/);
    assert.ok(line && says(line.rule, "border-top", /^1px solid/));
    assert.deepEqual(others, []);
  });

  it("leave the row that adds to a PM without a line", () => {
    assert.ok(onPm.has("cl-add"));
    assert.deepEqual(drawn(/\.cl-add$/), []);
  });
});

it("lets a step's minimum, maximum and unit shrink to their thirds", () => {
  for (const each of [".cl-limits > .co-field", ".cl-limits .hum-input"])
    assert.ok(
      written.some(
        ({ selector, rule }) =>
          selector === each && says(rule, "min-width", "0"),
      ),
      each,
    );
});

it("cuts the spoken words of an audit row's other fields with the rest", () => {
  assert.ok(
    written.some(
      ({ selector, rule }) =>
        /(^| )\.audit-inline-more$/.test(selector) &&
        says(rule, "position", "relative"),
    ),
  );
});

describe("the type and corners every screen shares", () => {
  // Label art has the weights and corners it prints with.
  const screens = sheets
    .filter((file) => !file.startsWith("labels") && file !== "fonts.css")
    .flatMap((file) =>
      cssRules(read(file)).flatMap(({ selectors, declarations }) =>
        declarations.map(([property, value]) => ({
          at: `${file} ${selectors.join(", ")}`,
          property,
          value,
        })),
      ),
    );

  it("has text in 400, 500 and 600 only", () => {
    const odd = screens.filter(({ property, value }) => {
      const set =
        property === "font-weight"
          ? value
          : property === "font"
            ? /^\d{3}\b/.exec(value)?.[0]
            : undefined;
      return set && /^\d+$/.test(set) && !/^[456]00$/.test(set);
    });
    assert.deepEqual(odd, []);
  });

  it("writes no words in capitals", () => {
    assert.deepEqual(
      screens.filter(
        ({ at, value }) =>
          value === "uppercase" && !at.endsWith("first-letter"),
      ),
      [],
    );
  });

  it("has blue text at 600 only for what is chosen, or a figure", () => {
    // The count of open jobs in the asset register is a figure.
    const left = /:checked|\[aria-(current|selected)|\.is-current|open-jobs/;
    const heavy = sheets.flatMap((file) =>
      cssRules(read(file)).filter(({ selectors, declarations }) => {
        const own = new Map(declarations);
        return (
          /^var\(--(link|tab-current)-fg\)$/.test(own.get("color") ?? "") &&
          own.get("font-weight") === "600" &&
          !selectors.every((selector) => left.test(selector))
        );
      }),
    );
    assert.deepEqual(heavy, []);
  });

  it("takes corners of 4px to 8px from the shared sizes", () => {
    assert.deepEqual(
      screens.filter(
        ({ property, value }) =>
          property === "border-radius" && /^[4-8]px$/.test(value),
      ),
      [],
    );
  });
});
