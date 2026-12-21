import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  liftAndroidRadius,
  nativeLift,
  nativeWash,
  parseColor,
  primitives,
  resolvedColors,
  type Scheme,
} from "../src/index.ts";
import { declarations, designMd } from "./design-md.ts";

const generated = readFileSync(
  new URL("../tokens.css", import.meta.url),
  "utf8",
);
const css = {
  light: declarations(generated, ":root"),
  dark: declarations(generated, '[data-theme="dark"]'),
};

/** One section of DESIGN.md's Pass 2 look, from its heading to the next. */
function section(heading: string): string {
  const start = designMd.indexOf(`### ${heading}`);
  assert.ok(start >= 0, heading);
  const end = designMd.indexOf("\n### ", start + 4);
  return designMd.slice(start, end);
}

/** `5.4` (per cent, as DESIGN.md writes it) as `0.054`. */
const share = (percent: string | undefined) =>
  Number((Number(percent) / 100).toFixed(4));

const hex = (rgb: readonly number[]) =>
  `#${rgb.map((c) => c.toString(16).padStart(2, "0").toUpperCase()).join("")}`;

/** A CSS gradient's stops as colour hex, alpha and px. */
function gradientStops(gradient: string) {
  return [...gradient.matchAll(/(rgba\([^)]+\))\s+(\d+)px/g)].map(
    ([, colour, at]) => {
      const { rgb, alpha } = parseColor(colour as string);
      return { color: hex(rgb), alpha, at: Number(at) };
    },
  );
}

describe("page wash", () => {
  const wash = section("Wash (page background on main tabs)");
  const light =
    /\*\*Light:\*\* `--brand-violet` \(`(#\w{6})`\) at `([\d.]+)%` at the very top, `([\d.]+)%` at `(\d+)px`, gone by `(\d+)px`/.exec(
      wash,
    );
  const dark =
    /\*\*Dark:\*\* `(#\w{6})` at `([\d.]+)%` at the top, about `([\d.]+)%` at `(\d+)px`, gone by `(\d+)px`/.exec(
      wash,
    );

  for (const [scheme, doc] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    it(`${scheme} --wash-page has DESIGN.md's colour and stops`, () => {
      assert.ok(doc, `DESIGN.md ${scheme} wash line`);
      const [, color, top, mid, midAt, end] = doc;
      assert.deepEqual(gradientStops(css[scheme].get("--wash-page") ?? ""), [
        { color, alpha: share(top), at: 0 },
        { color, alpha: share(mid), at: Number(midAt) },
        { color, alpha: 0, at: Number(end) },
      ]);
    });

    it(`${scheme} phone wash draws the same stops as the web`, () => {
      const phone = nativeWash(scheme);
      assert.deepEqual(
        phone.stops.map((s) => ({ color: phone.color, ...s })),
        gradientStops(css[scheme].get("--wash-page") ?? "").map(
          ({ color, alpha, at }) => ({ color, at, alpha }),
        ),
      );
      assert.equal(phone.height, phone.stops.at(-1)?.at);
    });
  }

  it("is the scheme's brand violet and never stronger than 9% in light", () => {
    for (const scheme of ["light", "dark"] as const) {
      assert.equal(
        nativeWash(scheme).color,
        resolvedColors(scheme)["brand-violet"],
      );
    }
    assert.ok(
      Math.max(...nativeWash("light").stops.map((s) => s.alpha)) <= 0.09,
    );
  });
});

describe("lift", () => {
  const lift = section("Lift (at most one lifted card per screen)");

  it("light: a 1px violet 8% ring over a violet-tinted shadow", () => {
    assert.match(lift, /\*\*Light:\*\* `1px` violet `8%` ring/);
    const [ring, ...shadow] = (css.light.get("--lift-shadow") ?? "").split(
      /,\s*(?![^(]*\))/,
    );
    assert.equal(ring, "0 0 0 1px rgba(48, 79, 211, 0.08)");
    assert.ok(shadow.some((s) => s.includes("rgba(48, 79, 211,")));
    assert.equal(css.light.get("--lift-bg"), "var(--bg-sheet)");
  });

  it("dark: elevated surface, white 10% ring, violet-300 top edge, no shadow", () => {
    assert.match(
      lift,
      /\*\*Dark:\*\* `--bg-elevated` \(graphite-850\) surface, white `10%` ring, `1px` violet-300 top edge, no shadow/,
    );
    assert.equal(css.dark.get("--lift-bg"), "var(--bg-elevated)");
    assert.equal(
      css.dark.get("--lift-shadow"),
      `inset 0 1px 0 ${primitives["violet-300"]}, 0 0 0 1px rgba(255, 255, 255, 0.1)`,
    );
  });

  it("Android: DESIGN.md's radius, a static shadow, the same ring", () => {
    const radius = /\*\*Android:\*\* radius `(\d+)dp`/.exec(lift)?.[1];
    assert.equal(liftAndroidRadius, Number(radius));
    const android = nativeLift("android", "light");
    assert.equal(android.borderRadius, liftAndroidRadius);
    assert.ok(
      android.boxShadow.startsWith("0 0 0 1px rgba(48, 79, 211, 0.08)"),
    );
    assert.equal(
      nativeLift("android", "dark").boxShadow,
      css.dark.get("--lift-shadow"),
    );
  });

  for (const scheme of ["light", "dark"] as Scheme[]) {
    it(`${scheme} iOS lift is the web lift`, () => {
      const ios = nativeLift("ios", scheme);
      assert.equal(ios.boxShadow, css[scheme].get("--lift-shadow"));
      const bg = /^var\(--([\w-]+)\)$/.exec(
        css[scheme].get("--lift-bg") ?? "",
      )?.[1];
      assert.equal(
        ios.backgroundColor,
        resolvedColors(scheme)[bg as keyof ReturnType<typeof resolvedColors>],
      );
      assert.equal(ios.borderRadius, undefined);
    });
  }
});

describe("web rail and footer", () => {
  const rail = section(
    "Web rail and footer (replaces the Obsidian sidebar and status bar)",
  );
  const fills = /Hover `(rgba\([^)]+\))`, press `(rgba\([^)]+\))`/.exec(rail);

  it("light rail is DESIGN.md's ground, fills and secondary label", () => {
    const light = resolvedColors("light");
    assert.match(rail, /\*\*Rail:\*\* `#F4F6FA`/);
    assert.equal(light["bg-dock"], "#F4F6FA");
    assert.equal(light["nav-fg"], light["text-secondary"]);
    assert.equal(light["focus-ring-on-dock"], light["focus-ring"]);
    assert.ok(fills);
    assert.deepEqual(
      parseColor(light["nav-hover-bg"]),
      parseColor(fills[1] as string),
    );
    assert.deepEqual(
      parseColor(light["nav-press-bg"]),
      parseColor(fills[2] as string),
    );
  });

  it("dark rail is graphite-925 with a violet-300 10% hairline and #60A5FA focus", () => {
    const dark = resolvedColors("dark");
    assert.equal(dark["bg-dock"], primitives["graphite-925"]);
    assert.equal(dark["focus-ring-on-dock"], "#60A5FA");
    assert.equal(dark["nav-current-bg"], "#3658D6");
    const { rgb, alpha } = parseColor(dark["nav-hairline"]);
    assert.equal(hex(rgb), primitives["violet-300"]);
    assert.equal(alpha, 0.1);
  });
});
