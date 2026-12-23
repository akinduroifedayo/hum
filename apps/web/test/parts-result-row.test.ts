import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { test } from "node:test";
import {
  type ColorTokenName,
  contrastRatio,
  contrastThreshold,
  flatten,
  resolvedColors,
} from "@hum/tokens";
import ts from "typescript";
import { cssRules, spelledOut } from "./css-rules.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { PurchaseBadge } = await import("../src/PurchaseBadge.tsx");

const css = readFileSync(
  new URL("../src/parts-catalogue.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function lastToken(
  selector: string,
  property: string,
): ColorTokenName | undefined {
  let found: string | undefined;
  for (const [, selectors = "", body = ""] of css.matchAll(
    /([^{}]+)\{([^{}]*)\}/g,
  )) {
    if (!selectors.split(",").some((s) => s.trim() === selector)) continue;
    found =
      new RegExp(`(?:^|;)\\s*${property}:[^;]*var\\(--([\\w-]+)\\)`).exec(
        body,
      )?.[1] ?? found;
  }
  return found as ColorTokenName | undefined;
}

const rows = [
  {
    row: "Part",
    base: ".parts-result-btn",
    selected: '.parts-result-btn[aria-current="true"]',
    parts: [
      ["name", undefined],
      ["unit", ".parts-result-meta"],
      ["scope", ".parts-scope-badge"],
      ["quantity", ".parts-result-avail"],
    ],
  },
  {
    row: "picker",
    base: ".parts-fit-picker-btn",
    selected: ".parts-fit-picker-btn.is-selected",
    parts: [
      ["name", ".parts-fit-picker-name"],
      ["code", ".parts-fit-code"],
      ["scope", ".parts-scope-badge"],
      ["linked tag", ".parts-fit-linked-tag"],
      ["availability", ".parts-fit-picker-avail"],
    ],
  },
] as const;

for (const scheme of ["light", "dark"] as const) {
  const colors = resolvedColors(scheme);
  for (const { row, base, selected, parts } of rows) {
    const fill = lastToken(selected, "background");
    for (const [what, part] of parts)
      test(`${scheme}: the selected ${row} row's ${what} is readable`, () => {
        assert.ok(fill, "the selected row has a fill");
        const ink =
          (part &&
            (lastToken(`${selected} ${part}`, "color") ??
              lastToken(part, "color"))) ??
          lastToken(selected, "color") ??
          lastToken(base, "color");
        assert.ok(ink, `the ${what} has a colour`);
        const ratio = contrastRatio(colors[ink], colors[fill]);
        assert.ok(
          ratio >= contrastThreshold.AA,
          `--${ink} on --${fill} is ${ratio.toFixed(2)}:1`,
        );
      });

    test(`${scheme}: the focused selected ${row} row's ring stands off its fill`, () => {
      const ring = lastToken(`${base}:focus-visible`, "outline");
      assert.ok(ring && fill, "the focused selected row has a ring and a fill");
      const ratio = contrastRatio(colors[ring], colors[fill]);
      assert.ok(
        ratio >= contrastThreshold["AA-UI"],
        `--${ring} on --${fill} is ${ratio.toFixed(2)}:1`,
      );
    });
  }
}

/** What a row's states set. `parts-catalogue.css` paints the row, and the
 * heavier rules in `register.css` answer for a held one. */
const written = [
  "work-orders.css",
  "parts-catalogue.css",
  "register.css",
].flatMap((file) =>
  cssRules(readFileSync(new URL(file, src), "utf8")).flatMap((rule) =>
    rule.selectors
      .flatMap(spelledOut)
      .map((selector) => [selector, rule.declarations] as const),
  ),
);
const set = (selectors: readonly string[], property: RegExp) =>
  written
    .filter(([selector]) => selectors.includes(selector))
    .flatMap(([, declarations]) => declarations)
    .filter(([name]) => property.test(name))
    .at(-1)?.[1];

const hexOf = (rgb: readonly number[]) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Each word a row can hold and its ink. A status's is read off the badge. */
const labels = [
  ...["pending", "rejected", "approved"].map((state) => [
    state,
    /\btext-(signal-[\w-]+)/.exec(
      renderToStaticMarkup(createElement(PurchaseBadge, { state }, state)),
    )?.[1],
  ]),
  ["the amount", "text-primary"],
  ["the chosen name", "tab-current-fg"],
  ["the quiet line", lastToken(".parts-result-meta", "color")],
] as [string, ColorTokenName | undefined][];

const row = ".parts-result-btn";
const chosen = `${row}[aria-current="true"]`;
const moments = [
  ["resting", [row]],
  ["hovered", [row, `${row}:hover`]],
  ["held", [row, `${row}:hover`, `${row}:active`, `.shell ${row}:active`]],
  ["chosen", [row, chosen]],
  ["chosen and hovered", [row, `${row}:hover`, chosen]],
  [
    "chosen and held",
    [
      row,
      `${row}:hover`,
      `${row}:active`,
      `.shell ${row}:active`,
      chosen,
    ].concat(`.shell ${chosen}:active`),
  ],
] as const;

for (const scheme of ["light", "dark"] as const) {
  const colors = resolvedColors(scheme);
  /** A colour as it is painted: a token, or the mix a held row names. */
  const painted = (value: string): string => {
    const token = /^var\(--([\w-]+)\)$/.exec(value)?.[1];
    if (token) {
      const own = set([".shell"], new RegExp(`^--${token}$`));
      return own ? painted(own) : colors[token as ColorTokenName];
    }
    const mix =
      /^color-mix\(\s*in srgb,\s*(var\(--[\w-]+\)) (\d+)%,\s*(var\(--[\w-]+\))\s*\)$/.exec(
        value,
      );
    assert.ok(mix, `cannot read ${value}`);
    const [, one = "", share = "", other = ""] = mix;
    const [a, b] = [one, other].map((each) =>
      flatten(painted(each), "#FFFFFF"),
    );
    return hexOf(
      [0, 1, 2].map(
        (i) =>
          ((a?.[i] ?? 0) * Number(share) +
            (b?.[i] ?? 0) * (100 - Number(share))) /
          100,
      ),
    );
  };
  for (const [moment, selectors] of moments)
    for (const [word, ink] of labels)
      test(`${scheme}: ${word} reads on a ${moment} row`, () => {
        // The list lies on the page's own ground.
        let ground = colors["bg-ground"];
        const own = set(selectors, /^background(-color)?$/);
        if (own && own !== "transparent")
          ground = hexOf(flatten(painted(own), ground));
        const press = /^linear-gradient\((var\(--[\w-]+\)),/.exec(
          set(selectors, /^background-image$/) ?? "",
        )?.[1];
        if (press) ground = hexOf(flatten(painted(press), ground));
        assert.ok(ink, `${word} has a colour`);
        const shows = painted(
          set(selectors, new RegExp(`^--${ink}$`)) ?? `var(--${ink})`,
        );
        const ratio = contrastRatio(shows, ground);
        assert.ok(
          ratio >= contrastThreshold.AA,
          `${shows} on ${ground} is ${ratio.toFixed(2)}:1`,
        );
      });
}
