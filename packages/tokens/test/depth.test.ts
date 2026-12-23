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
} from "../src/index.ts";
import { declarations, designMd, withoutMedia } from "./design-md.ts";

const generated = readFileSync(
  new URL("../tokens.css", import.meta.url),
  "utf8",
);
const css = {
  light: declarations(withoutMedia(generated), ":root"),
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

describe("web panels are flat", () => {
  for (const scheme of ["light", "dark"] as const)
    it(`${scheme}: no wash and no resting shadow, only a hairline ring`, () => {
      assert.equal(css[scheme].get("--wash-page"), "none");
      assert.equal(css[scheme].get("--shadow-sheet"), "none");
      assert.equal(css[scheme].get("--lift-bg"), "var(--bg-sheet)");
      assert.equal(
        css[scheme].get("--lift-shadow"),
        "0 0 0 1px var(--border-hairline)",
      );
    });
});

describe("phone page wash", () => {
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
    it(`${scheme} has DESIGN.md's colour and stops`, () => {
      assert.ok(doc, `DESIGN.md ${scheme} wash line`);
      const [, color, top, mid, midAt, end] = doc;
      const phone = nativeWash(scheme);
      assert.equal(phone.color, color);
      assert.deepEqual(
        phone.stops.map(({ at, alpha }) => ({ at, alpha })),
        [
          { at: 0, alpha: share(top) },
          { at: Number(midAt), alpha: share(mid) },
          { at: Number(end), alpha: 0 },
        ],
      );
      assert.equal(phone.height, Number(end));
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

describe("phone lift", () => {
  const lift = section("Lift (at most one lifted card per screen)");

  it("light: a 1px violet 8% ring over a violet-tinted shadow", () => {
    assert.match(lift, /\*\*Light:\*\* `1px` violet `8%` ring/);
    const [ring, ...shadow] = nativeLift("ios", "light").boxShadow.split(
      /,\s*(?![^(]*\))/,
    );
    assert.equal(ring, "0 0 0 1px rgba(48, 79, 211, 0.08)");
    assert.ok(shadow.some((s) => s.includes("rgba(48, 79, 211,")));
    assert.equal(
      nativeLift("ios", "light").backgroundColor,
      resolvedColors("light")["bg-sheet"],
    );
  });

  it("dark: elevated surface, white 10% ring, violet-300 top edge, no shadow", () => {
    assert.match(
      lift,
      /\*\*Dark:\*\* `--bg-elevated` \(graphite-850\) surface, white `10%` ring, `1px` violet-300 top edge, no shadow/,
    );
    const dark = nativeLift("ios", "dark");
    assert.equal(dark.backgroundColor, resolvedColors("dark")["bg-elevated"]);
    assert.equal(
      dark.boxShadow,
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
      nativeLift("ios", "dark").boxShadow,
    );
  });

  it("iOS keeps the card's own corners", () => {
    for (const scheme of ["light", "dark"] as const)
      assert.equal(nativeLift("ios", scheme).borderRadius, undefined);
  });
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

  it("dark dock is the rail's navy with a violet-300 10% hairline and focus", () => {
    const dark = resolvedColors("dark");
    assert.equal(dark["bg-dock"], "#0B0F18");
    assert.equal(dark["focus-ring-on-dock"], primitives["violet-300"]);
    assert.equal(dark["nav-current-bg"], "#3658D6");
    const { rgb, alpha } = parseColor(dark["nav-hairline"]);
    assert.equal(hex(rgb), primitives["violet-300"]);
    assert.equal(alpha, 0.1);
  });
});
