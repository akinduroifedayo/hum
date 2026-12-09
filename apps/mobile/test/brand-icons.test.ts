import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { brandGlyphs } from "../src/shell/brand-icons.ts";

// The phone draws these icons from code; each must match its approved file
// in brand/icons (#175: the Break-in icon, option B, and the lock dialog's
// row icons).

type Drawn = { d: string } | { rect: number[] } | { circle: number[] };

function fileShapes(name: string): { strokeWidth: number; shapes: Drawn[] } {
  const svg = readFileSync(
    new URL(`../../../brand/icons/${name}.svg`, import.meta.url),
    "utf8",
  );
  const attrs = (text: string) =>
    Object.fromEntries(
      [...text.matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]),
    );
  const root = attrs(/<svg([^>]*)>/.exec(svg)?.[1] ?? "");
  const body = svg.replace(/^<svg[^>]*>|<\/svg>\s*$/g, "");
  const shapes = [...body.matchAll(/<(path|rect|circle)\s([^>]*?)\/>/g)].map(
    ([, kind, text = ""]): Drawn => {
      const a = attrs(text);
      if (kind === "path") return { d: a.d ?? "" };
      if (kind === "rect")
        return {
          rect: [a.x, a.y, a.width, a.height, a.rx].map(Number),
        };
      return { circle: [a.cx, a.cy, a.r].map(Number) };
    },
  );
  return { strokeWidth: Number(root["stroke-width"]), shapes };
}

describe("brand icons on the phone", () => {
  for (const [name, glyph] of Object.entries(brandGlyphs))
    it(`${name} matches brand/icons/${name}.svg`, () => {
      const drawn = {
        strokeWidth: glyph.strokeWidth,
        shapes: glyph.shapes.map(
          (s): Drawn =>
            "d" in s
              ? { d: s.d }
              : "rect" in s
                ? { rect: [...s.rect] }
                : { circle: [...s.circle] },
        ),
      };
      assert.deepEqual(drawn, fileShapes(name));
    });
});

describe("phone tab bar icons (#678)", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  it("Today, Assets, Parts and Inbox draw their brand icons", () => {
    for (const name of ["today", "asset", "part", "inbox"])
      assert.ok(name in brandGlyphs, name);
    assert.match(shell, /today: "today",/);
    assert.match(shell, /assets: "asset",/);
    assert.match(shell, /parts: "part",/);
    assert.match(shell, /inbox: "inbox",/);
  });
  it("every tab icon draws at the 1.75 nav stroke", () => {
    assert.match(shell, /const navStroke = 1\.75;/);
    assert.match(
      shell,
      /<Icon\s+name=\{tabIcons\[tab\.id\]\}\s+color=\{color\}\s+strokeWidth=\{navStroke\}\s*\/>/,
    );
  });
});
