import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generateCss,
  humTheme,
  type NextColorName,
  nextResolvedColors,
  resolvedColors,
  type Scheme,
  themeKeyToCssToken,
} from "../src/index.ts";
import { designMd, resolveVar } from "./design-md.ts";

const css = generateCss();
const at = css.indexOf(':root[data-look="next"]');
const base = css.slice(0, at);
const next = css.slice(at);

interface Rule {
  media: string;
  selectors: string[];
  values: Map<string, string>;
}

function rulesOf(text: string): Rule[] {
  const rules: Rule[] = [];
  let media = "";
  for (const m of text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/(@media [^{]+)\{|([^{}]+)\{([^{}]*)\}|\}/g)) {
    if (m[1]) media = m[1].slice(7).trim();
    else if (m[2] !== undefined)
      rules.push({
        media,
        selectors: m[2].split(",").map((s) => s.trim()),
        values: new Map(
          [...(m[3] ?? "").matchAll(/([\w-]+):\s*([^;]+);/g)].map((d) => [
            d[1] as string,
            (d[2] as string).replace(/\s+/g, " "),
          ]),
        ),
      });
    else media = "";
  }
  return rules;
}

/** An element as its selector parts, outermost first: `:root`, a class, `[data-theme="dark"]`. */
type Path = string[][];

const PART = /:not\(([^)]+)\)|:root|\.[\w-]+|\[[^\]]+\]/g;

function matchesOne(compound: string, element: string[]): boolean {
  return [...compound.matchAll(PART)].every((m) => {
    if (!m[1]) return element.includes(m[0]);
    return !element.some(
      (part) => part === m[1] || part.startsWith(`${m[1]?.slice(0, -1)}=`),
    );
  });
}

function matches(selector: string, path: Path): boolean {
  const compounds = selector.split(" ");
  const last = compounds.pop() as string;
  if (!matchesOne(last, path.at(-1) as string[])) return false;
  const above = path.slice(0, -1);
  while (compounds.length > 0) {
    const compound = compounds.pop() as string;
    while (above.length > 0 && !matchesOne(compound, above.at(-1) as string[]))
      above.pop();
    if (above.length === 0) return false;
    above.pop();
  }
  return true;
}

const specificity = (selector: string) => [...selector.matchAll(PART)].length;

/** Every token as it computes on the last element, by the cascade and inheritance. */
function computed(
  path: Path,
  { system = "light", width = 1440 }: { system?: Scheme; width?: number } = {},
): Map<string, string> {
  const applies = (media: string) =>
    media === "" ||
    media.split(" and ").every((query) => {
      if (query === "(prefers-color-scheme: dark)") return system === "dark";
      const [, edge, px] = /\((min|max)-width: (\d+)px\)/.exec(query) ?? [];
      if (edge === "min") return width >= Number(px);
      if (edge === "max") return width <= Number(px);
      return false;
    });
  const rules = rulesOf(css).filter((rule) => applies(rule.media));
  let inherited = new Map<string, string>();
  path.forEach((_, depth) => {
    const here = path.slice(0, depth + 1);
    const own = new Map<string, string>();
    rules
      .flatMap((rule) => {
        const hit = rule.selectors
          .filter((selector) => matches(selector, here))
          .map(specificity);
        return hit.length ? [{ rule, weight: Math.max(...hit) }] : [];
      })
      .sort((a, b) => a.weight - b.weight)
      .forEach(({ rule }) => {
        for (const [name, value] of rule.values) own.set(name, value);
      });
    const all = new Map([...inherited, ...own]);
    // A custom property's var() resolves on the element that declares it.
    const resolved = new Map(all);
    for (const name of own.keys())
      if (/^var\(--[\w-]+\)$/.test(own.get(name) as string))
        resolved.set(name, resolveVar(all, name));
    inherited = resolved;
  });
  return inherited;
}

const theme = (scheme: Scheme) => `[data-theme="${scheme}"]`;
const root = (...parts: string[]) => [":root", '[data-look="next"]', ...parts];

function assertColours(
  got: Map<string, string>,
  scheme: Scheme,
  scope: "page" | "rail" = "page",
) {
  for (const [name, value] of Object.entries(nextResolvedColors(scheme, scope)))
    assert.equal(got.get(`--${name}`), value, `--${name}, ${scope} ${scheme}`);
}

describe("the new look's token block", () => {
  it("keeps every selector under the switch, media blocks included", () => {
    const rules = rulesOf(next);
    assert.ok(rules.length > 5);
    for (const rule of rules)
      for (const selector of rule.selectors)
        assert.match(selector, /^(:root)?\[data-look="next"\]/);
  });

  it("leaves today's web values and the phone theme alone", () => {
    assert.doesNotMatch(
      base,
      /data-look|--(header-rule|link-fg|rail-|data-limit|data-series-[23])/,
    );
    for (const scheme of ["light", "dark"] as const) {
      const today = resolvedColors(scheme);
      const got = computed([[":root", theme(scheme)]]);
      for (const [name, value] of Object.entries(today))
        assert.equal(got.get(`--${name}`), value, name);
      for (const [key, token] of Object.entries(themeKeyToCssToken))
        assert.equal(
          humTheme[scheme][key as keyof (typeof humTheme)["light"]],
          today[token],
        );
    }
  });
});

describe("the colours an author picks for a chart", () => {
  const names = ["data-series-2", "data-series-3"] as const;

  it("stay undefined with the switch off, so today's charts keep theirs", () => {
    for (const system of ["light", "dark"] as const)
      for (const page of [
        [":root"],
        [":root", theme("light")],
        [":root", theme("dark")],
      ])
        for (const name of names)
          assert.equal(
            computed([page], { system }).get(`--${name}`),
            undefined,
          );
    for (const scheme of ["light", "dark"] as const)
      for (const name of names) assert.ok(!(name in resolvedColors(scheme)));
  });

  it("reach web and phones with the switch on", () => {
    const want = {
      light: ["#1A93A3", "#AE3577"],
      dark: ["#178695", "#EE82B8"],
    };
    for (const scheme of ["light", "dark"] as const) {
      const web = computed([root(theme(scheme))]);
      const phone = nextResolvedColors(scheme);
      assert.deepEqual(
        names.map((name) => web.get(`--${name}`)),
        want[scheme],
      );
      assert.deepEqual(
        names.map((name) => phone[name]),
        want[scheme],
      );
    }
  });
});

describe("the new look's themes", () => {
  it("follows the system, and a forced theme wins either way", () => {
    assertColours(computed([root()]), "light");
    assertColours(computed([root()], { system: "dark" }), "dark");
    for (const system of ["light", "dark"] as const)
      for (const forced of ["light", "dark"] as const)
        assertColours(computed([root(theme(forced))], { system }), forced);
  });

  it("gives a part with its own theme that theme's whole set", () => {
    for (const system of ["light", "dark"] as const)
      for (const page of [root(), root(theme("light")), root(theme("dark"))])
        for (const part of ["light", "dark"] as const) {
          assertColours(computed([page, [theme(part)]], { system }), part);
          const nested = part === "light" ? "dark" : "light";
          assertColours(
            computed([page, [theme(part)], [theme(nested)]], { system }),
            nested,
          );
        }
  });

  it("sets the rail's colours inside the rail and nowhere else", () => {
    const dock = [".shell-dock"];
    for (const [page, system, scheme] of [
      [root(), "light", "light"],
      [root(), "dark", "dark"],
      [root(theme("light")), "dark", "light"],
      [root(theme("dark")), "light", "dark"],
    ] as const) {
      assertColours(computed([page, dock], { system }), scheme, "rail");
      assertColours(computed([page, [".shell-status"]], { system }), scheme);
      // A tip opened from the rail, with the page's theme or its own.
      assertColours(computed([page, dock, [".dock-tip"]], { system }), scheme);
      assertColours(
        computed([page, dock, [".dock-tip", theme("dark")]], { system }),
        "dark",
      );
      // Under 768px the sign-in page's rail is a header.
      assertColours(computed([page, dock], { system, width: 767 }), scheme);
    }
  });
});

describe("the new look's values", () => {
  const between = (from: string, to: string) =>
    designMd.slice(designMd.indexOf(from), designMd.indexOf(to));
  const sections =
    between("## New look, behind the switch", "### Work order page") +
    between("#### Chart types an author chooses", "### Reports pages");
  const rows = [...sections.matchAll(/^\|(.+)\|$/gm)].map((m) =>
    (m[1] as string).split("|").map((cell) => cell.trim()),
  );
  const names = (cell: string) =>
    [...cell.matchAll(/`--([\w-]+)`/g)].map((m) => m[1] as NextColorName);

  it("matches every colour in DESIGN.md's table", () => {
    let checked = 0;
    for (const cells of rows) {
      const [, tokens = "", ...schemes] = cells;
      if (names(tokens).length === 0) continue;
      const scope = tokens.includes("inside the rail") ? "rail" : "page";
      schemes.forEach((cell, i) => {
        const got = nextResolvedColors(i === 0 ? "light" : "dark", scope);
        const hexes = cell.match(/#[0-9A-F]{6}/g);
        const whites = [...cell.matchAll(/(\d+)%/g)].map(
          (m) => `rgba(255, 255, 255, ${Number(m[1]) / 100})`,
        );
        const values = hexes ?? whites;
        assert.ok(values.length > 0, cell);
        names(tokens).forEach((name, n) => {
          // "8%, 14%" pairs with the names in order; the lines row names
          // --nav-hairline and --border-hairline together for its first value.
          const order =
            values.length === 1
              ? 0
              : name === "border-strong"
                ? 1
                : name.endsWith("hairline")
                  ? 0
                  : n;
          assert.equal(got[name], values[order], `--${name}: ${cell}`);
          checked += 1;
        });
      });
    }
    assert.equal(checked, 76);
  });

  it("carries the sizes and type DESIGN.md gives", () => {
    const got = computed([root()]);
    const want = {
      "--type-title-page-size": "min(1.5rem, 40px)",
      "--type-title-page-weight": "600",
      "--type-title-page-tracking": "-0.022em",
      "--type-title-section-size": "14px",
      "--type-title-section-weight": "600",
      "--type-row-title-size": "14px",
      "--type-row-title-weight": "500",
      "--type-body-size": "14px",
      "--type-meta-size": "12.5px",
      "--type-pill-size": "12.5px",
      "--radius-action": "8px",
      "--radius-sheet": "10px",
      "--height-btn-primary": "32px",
      "--height-btn-secondary": "32px",
      "--height-input": "36px",
      "--web-row-height": "40px",
      "--shadow-sheet": "none",
      "--wash-page": "none",
    };
    for (const [name, value] of Object.entries(want))
      assert.equal(got.get(name), value, name);
    const narrow = computed([root()], { width: 390 });
    assert.equal(narrow.get("--type-title-page-size"), "min(1.375rem, 40px)");
    const line = (css: Map<string, string>, px: number) =>
      Math.round(Number(css.get("--type-title-page-line-height")) * px);
    assert.equal(line(got, 24), 32);
    assert.equal(line(narrow, 22), 28);
  });
});
