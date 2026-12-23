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
  const names =
    property === "border-color" ? ["border", "border-color"] : [property];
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
    ".guest-row": "a row that opens a page",
    ".notif-push-card": "its radio dot has the outline",
    ".pm-mode": "its radio dot has the outline",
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
    /** Fills of a button, a link, a chip or an avatar, which hold no field. */
    const noField = [
      "btn-primary-bg",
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
    for (const field of [
      ".hum-input[readonly]",
      ".hum-input.auth-input.is-locked",
    ])
      assert.equal(
        token(shown(field, "border-color")),
        "border-control",
        field,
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

  it("cover the filter that is a list inside a button's box", () => {
    assert.equal(
      token(shown(".flg-chips .flg-chip-select", "border-color")),
      "border-control",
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
    // The nameplate form and the PM draft each name it.
    assert.equal(shares.length, 2);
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
    const widths = columns
      .filter(({ selector }) => selector.startsWith(".loc-table"))
      .flatMap(({ rule }) => rule.declarations)
      .filter(([name]) => name === "width")
      .map(([, value]) => Number.parseFloat(value));
    assert.ok(widths.length > 0);
    assert.ok(Math.min(...widths) >= 44, widths.join());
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

  it("include the picture in a row of assets", () => {
    for (const side of ["min-width", "min-height"])
      assert.equal(
        shown(".asset-row-open .asset-picture", side, coarse),
        "44px",
      );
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
