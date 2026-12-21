import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
  HUM_MARK,
  HUM_MARK_16,
  humMarkAt,
  humMarkTiles,
} from "../src/hum-mark.ts";

// The real Hum mark (#296): web and phone draw the checked-in files' paths.

const LOGO = new URL("../../../brand/logo/", import.meta.url);
const COLOURS = [
  "black",
  "blue",
  "ice",
  "lilac",
  "porcelain",
  "violet-950",
  "violet",
  "white",
];

function svg(file: string) {
  const text = fs.readFileSync(new URL(file, LOGO), "utf8");
  const attr = (name: string) =>
    text.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
  const paths = [...text.matchAll(/<path\b[^>]*\sd="([^"]*)"/g)];
  return {
    viewBox: attr("viewBox"),
    width: Number(attr("width")),
    height: Number(attr("height")),
    crisp: attr("shape-rendering") === "crispEdges",
    evenOdd: /fill-rule="evenodd"/.test(text),
    d: paths.map((match) => match[1]),
  };
}

describe("the Hum mark web and phone draw (#296)", () => {
  for (const [name, mark] of [
    ["hum-mark", HUM_MARK],
    ["hum-mark-16", HUM_MARK_16],
  ] as const)
    it(`is ${name}-*.svg verbatim, the same in every colour`, () => {
      for (const colour of COLOURS) {
        const file = svg(`${name}-${colour}.svg`);
        assert.deepEqual(file.d, [mark.d], `${name}-${colour}.svg`);
        assert.equal(file.viewBox, mark.viewBox);
        assert.equal(file.width, mark.width);
        assert.equal(file.height, mark.height);
        assert.equal(file.crisp, mark.crisp);
        assert.ok(file.evenOdd);
      }
    });

  it("draws the pixel-snapped file only at exactly 16, keeping the aspect ratio", () => {
    assert.deepEqual(humMarkAt(16), {
      file: HUM_MARK_16,
      width: 16,
      height: 16,
    });
    for (const height of [18, 20, 28, 30]) {
      const at = humMarkAt(height);
      assert.equal(at.file, HUM_MARK);
      assert.equal(at.height, height);
      assert.equal(at.width, (height * 24) / 32);
    }
    assert.equal(humMarkAt(15).file, HUM_MARK);
    assert.equal(humMarkAt(17).file, HUM_MARK);
  });

  it("keeps DESIGN.md's tile sizes", () => {
    assert.deepEqual(humMarkTiles.web, { tile: 32, radius: 9, mark: 20 });
    assert.deepEqual(humMarkTiles.rootBar, { tile: 28, radius: 8, mark: 18 });
    assert.deepEqual(humMarkTiles.auth.ios, { tile: 44, radius: 12, mark: 28 });
    assert.deepEqual(humMarkTiles.auth.android, {
      tile: 48,
      radius: 12,
      mark: 30,
    });
    assert.equal(humMarkTiles.source.mark, 16);
  });
});
